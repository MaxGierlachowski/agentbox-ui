// Home Assistant pattern proposals -> ONE model-free confirm/reject post. An external detector (no model
// call) writes a few candidate behaviour-pattern proposals to a JSON file; checkHaPatternProposals() turns
// that into exactly one post, reusing the 👍/👎 reaction every post already has -- no new UI, no model call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SystemBot } from '../src/system-bot.mjs';
import { normalize } from '../src/settings.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-ha-pattern-'));
const NOON = new Date(2026, 0, 14, 12, 0, 0).getTime();

function rig({ settings = {}, haProposalsPath } = {}) {
  const s = normalize({ systemBot: { enabled: true, debounceSeconds: 0, pauseMinutes: 0, ...settings } });
  const posts = [];
  const posted = new Set();
  const bot = new SystemBot(tmp(), {
    settings: () => s, now: () => NOON, timers: false, log: () => {},
    context: async (key, events) => ({ sig: `${key}:${events.length}`, cardId: events[0]?.cardId, title: events[0]?.title, context: {} }),
    post: (o) => { const id = `sysbot:${posts.length + 1}`; posts.push(o); posted.add(id); return id; },
    isPosted: (id) => posted.has(id),
    haProposalsPath,
  });
  return { bot, posts, posted };
}

function writeProposals(dir, proposals) {
  const p = path.join(dir, 'ha-pattern-proposals.json');
  fs.writeFileSync(p, JSON.stringify({ generated_at: NOON / 1000, proposals }));
  return p;
}

const SAMPLE = [
  { entity: 'alarm_control_panel.alarm', kind: 'weekday_routine', detail: '2.0x more active on weekdays', confidence: 'low', window_days: 9 },
  { entity: 'binary_sensor.x', kind: 'near_constant', detail: '2.0 state changes/day', confidence: 'low', window_days: 12 },
];

test('checkHaPatternProposals: no path configured -> 0, never throws', async () => {
  const r = rig({ haProposalsPath: null });
  assert.equal(await r.bot.checkHaPatternProposals(), 0);
  assert.equal(r.posts.length, 0);
});

test('checkHaPatternProposals: missing file -> 0, never throws', async () => {
  const r = rig({ haProposalsPath: path.join(tmp(), 'missing.json') });
  assert.equal(await r.bot.checkHaPatternProposals(), 0);
  assert.equal(r.posts.length, 0);
});

test('checkHaPatternProposals: malformed file -> 0, never throws', async () => {
  const dir = tmp();
  const p = path.join(dir, 'ha-pattern-proposals.json');
  fs.writeFileSync(p, '{not json');
  const r = rig({ haProposalsPath: p });
  assert.equal(await r.bot.checkHaPatternProposals(), 0);
  assert.equal(r.posts.length, 0);
});

test('checkHaPatternProposals: empty proposals list -> 0, no post', async () => {
  const r = rig({ haProposalsPath: writeProposals(tmp(), []) });
  assert.equal(await r.bot.checkHaPatternProposals(), 0);
  assert.equal(r.posts.length, 0);
});

test('checkHaPatternProposals: proposals -> exactly one post, involve=propose, listing every proposal', async () => {
  const r = rig({ haProposalsPath: writeProposals(tmp(), SAMPLE) });
  assert.equal(await r.bot.checkHaPatternProposals(), 1);
  assert.equal(r.posts.length, 1, 'one combined post, not one per proposal');
  assert.equal(r.posts[0].involve, 'propose');
  assert.match(r.posts[0].message, /alarm_control_panel\.alarm/);
  assert.match(r.posts[0].message, /binary_sensor\.x/);
  // no custom action buttons: confirm/reject is the existing 👍/👎 reaction.
  assert.deepEqual(r.posts[0].choices, []);
});

test('checkHaPatternProposals: the same unanswered proposal set never posts twice', async () => {
  const r = rig({ haProposalsPath: writeProposals(tmp(), SAMPLE) });
  assert.equal(await r.bot.checkHaPatternProposals(), 1);
  assert.equal(await r.bot.checkHaPatternProposals(), 0, 'same fingerprint, no second post');
  assert.equal(r.posts.length, 1);
});

test('checkHaPatternProposals: a different proposal set posts again', async () => {
  const dir = tmp();
  const r = rig({ haProposalsPath: writeProposals(dir, SAMPLE) });
  assert.equal(await r.bot.checkHaPatternProposals(), 1);
  writeProposals(dir, [{ entity: 'sensor.new', kind: 'weekend_routine', detail: 'x', confidence: 'medium', window_days: 15 }]);
  assert.equal(await r.bot.checkHaPatternProposals(), 1, 'different fingerprint -> posts again');
  assert.equal(r.posts.length, 2);
});

test('checkHaPatternProposals: the 👍/👎 reaction on the post is the confirm/reject signal in GET /api/feedback', async () => {
  const r = rig({ haProposalsPath: writeProposals(tmp(), SAMPLE) });
  await r.bot.checkHaPatternProposals();
  const postId = [...r.posted][0];
  assert.equal(r.bot.react(postId, 'up'), true);
  assert.equal(r.bot.reactionOf(postId), 'up');
  const fb = r.bot.feedback().find((x) => x.postId === postId);
  assert.equal(fb.key, 'ha-pattern-proposal', 'the feedback export identifies the post by its key');
  assert.equal(fb.reaction, 'up');
});
