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

const MUTE = { entity: 'binary_sensor.door', kind: 'mute_weekend', action: 'Tür-Alarm am Wochenende stumm schalten?', effect: 'Keine Tür-Meldungen mehr am Samstag und Sonntag.' };
const DELAY = { entity: 'alert.window', kind: 'later_alert', action: 'Fenster-Alarm erst nach 10 Minuten melden?', effect: 'Kurzes Lüften löst nichts mehr aus.' };
const SAMPLE = [MUTE, DELAY];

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

test('checkHaPatternProposals: one post per proposal, showing the question and its effect only', async () => {
  const r = rig({ haProposalsPath: writeProposals(tmp(), SAMPLE) });
  assert.equal(await r.bot.checkHaPatternProposals(), 2);
  assert.equal(r.posts[0].involve, 'propose');
  assert.ok(r.posts[0].message.includes(MUTE.action) && r.posts[0].message.includes(MUTE.effect));
  assert.doesNotMatch(r.posts[0].message, /binary_sensor|mute_weekend/);
  // no custom action buttons: confirm/reject is the existing 👍/👎 reaction.
  assert.deepEqual(r.posts[0].choices, []);
});

test('checkHaPatternProposals: a proposal without an action or an effect is never posted', async () => {
  const statistics = { entity: 'sensor.a', kind: 'weekday_routine', detail: '2.0x more active on weekdays' };
  const r = rig({ haProposalsPath: writeProposals(tmp(), [statistics, { ...MUTE, action: '' }, { ...DELAY, effect: ' ' }]) });
  assert.equal(await r.bot.checkHaPatternProposals(), 0);
  assert.equal(r.posts.length, 0);
});

test('checkHaPatternProposals: the same proposal never posts twice, a new one does', async () => {
  const dir = tmp();
  const r = rig({ haProposalsPath: writeProposals(dir, [MUTE]) });
  assert.equal(await r.bot.checkHaPatternProposals(), 1);
  writeProposals(dir, [{ ...MUTE, window_days: 30 }]);
  assert.equal(await r.bot.checkHaPatternProposals(), 0, 'more history is not a new proposal');
  writeProposals(dir, SAMPLE);
  assert.equal(await r.bot.checkHaPatternProposals(), 1);
  assert.equal(r.posts.length, 2);
});

test('checkHaPatternProposals: the 👍/👎 in GET /api/feedback names the reacted proposal', async () => {
  const r = rig({ haProposalsPath: writeProposals(tmp(), SAMPLE) });
  await r.bot.checkHaPatternProposals();
  const postId = [...r.posted][1];
  assert.equal(r.bot.react(postId, 'up'), true);
  const fb = r.bot.feedback().find((x) => x.postId === postId);
  assert.equal(fb.key, 'ha-pattern-proposal:alert.window:later_alert');
  assert.equal(fb.reaction, 'up');
});
