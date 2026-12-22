// Ace post ratings (ADR 0037 extension): a one-tap 👍/👎 on Ace's own posts, independent of how (or
// whether) the post was answered; a post that sat 48h+ unanswered and unreacted offers "Seltener so etwas?"
// once (never repeat-nagged); `SystemBot#feedback()` exports both for the assistant's own learning loop (`GET /api/feedback`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IGNORE_AFTER_MS, REACTIONS } from '../src/ace-policy.mjs';
import { SystemBot } from '../src/system-bot.mjs';
import { normalize } from '../src/settings.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-swipe-'));
const NOON = new Date(2026, 11, 19, 12, 0, 0).getTime();

function rig({ settings = {} } = {}) {
  let now = NOON;
  const s = normalize({ systemBot: { enabled: true, debounceSeconds: 0, pauseMinutes: 0, ...settings } });
  const posts = [];
  const posted = new Set();
  const closedExternally = new Set(); // simulates a post resolved/archived some other way
  const bot = new SystemBot(tmp(), {
    settings: () => s, now: () => now, timers: false, log: () => {},
    context: async (key, events) => ({ sig: `${key}:${events.length}`, cardId: events[0]?.cardId, title: events[0]?.title, context: {} }),
    post: (o) => { const id = `sysbot:${posts.length + 1}`; posts.push(o); posted.add(id); return id; },
    isPosted: (id) => posted.has(id) && !closedExternally.has(id),
  });
  return { bot, posts, posted, closedExternally, advance: (ms) => { now += ms; } };
}

test('IGNORE_AFTER_MS is 48h; REACTIONS is up/down', () => {
  assert.equal(IGNORE_AFTER_MS, 48 * 3600e3);
  assert.deepEqual(REACTIONS, ['up', 'down']);
});

test('react: records a 👍/👎 on a known post, independent of state; rejects unknown posts and values', () => {
  const r = rig();
  r.bot.data.posts.push({ at: NOON, key: 'card:c1', postId: 'p1', involve: 'ask', fingerprint: 'f1', cardId: 'c1' });
  assert.equal(r.bot.reactionOf('p1'), null);
  assert.equal(r.bot.react('p1', 'up'), true);
  assert.equal(r.bot.reactionOf('p1'), 'up');
  // Changing one's mind: the last tap wins.
  assert.equal(r.bot.react('p1', 'down'), true);
  assert.equal(r.bot.reactionOf('p1'), 'down');
  assert.equal(r.bot.react('p1', 'sideways'), false, 'an unknown reaction is rejected');
  assert.equal(r.bot.react('does-not-exist', 'up'), false, 'an unknown post is rejected');
  assert.equal(r.bot.status().log[0].outcome, 'reaction');
});

test('feedback(): one entry per post, its reaction (or null) and whether it was ever offered the ignored-post nudge', () => {
  const r = rig();
  r.bot.data.posts.push({ at: NOON, key: 'card:c1', postId: 'p1', involve: 'ask', fingerprint: 'f1', cardId: 'c1' });
  r.bot.data.posts.push({ at: NOON, key: 'card:c2', postId: 'p2', involve: 'propose', fingerprint: 'f2', cardId: 'c2' });
  r.bot.react('p1', 'up');
  const out = r.bot.feedback();
  assert.equal(out.length, 2);
  const p1 = out.find((x) => x.postId === 'p1');
  const p2 = out.find((x) => x.postId === 'p2');
  assert.deepEqual(p1, { postId: 'p1', cardId: 'c1', key: 'card:c1', involve: 'ask', at: NOON, reaction: 'up', reactedAt: NOON, ignored: false, ignoredAt: null, answer: null, answeredAt: null });
  assert.equal(p2.reaction, null);
  assert.equal(p2.ignored, false);
});

test('unreact: takes a 👍/👎 back (the undo of a rating); false when there is none or the post is unknown', () => {
  const r = rig();
  r.bot.data.posts.push({ at: NOON, key: 'card:c1', postId: 'p1', involve: 'ask', fingerprint: 'f1', cardId: 'c1' });
  assert.equal(r.bot.unreact('p1'), false, 'nothing to take back yet');
  r.bot.react('p1', 'down');
  assert.equal(r.bot.unreact('p1'), true);
  assert.equal(r.bot.reactionOf('p1'), null);
  assert.equal(r.bot.feedback()[0].reaction, null);
  assert.equal(r.bot.feedback()[0].reactedAt, null);
  assert.equal(r.bot.unreact('does-not-exist'), false);
  assert.equal(r.bot.status().log[0].outcome, 'reaction-removed');
});

test('recordAnswer: how the user answered a post (yes/no/later/undone) is exported with feedback(), the last answer wins', () => {
  const r = rig();
  r.bot.data.posts.push({ at: NOON, key: 'notify:backup', postId: 'p1', involve: 'propose', fingerprint: 'f1' });
  assert.equal(r.bot.recordAnswer('p1', 'later'), true);
  assert.deepEqual([r.bot.feedback()[0].answer, r.bot.feedback()[0].answeredAt], ['later', NOON]);
  r.advance(3 * 3600e3);
  assert.equal(r.bot.recordAnswer('p1', 'yes'), true);
  assert.deepEqual([r.bot.feedback()[0].answer, r.bot.feedback()[0].answeredAt], ['yes', NOON + 3 * 3600e3]);
  assert.equal(r.bot.recordAnswer('p1', 'maybe'), false, 'an unknown answer is rejected');
  assert.equal(r.bot.recordAnswer('nope', 'no'), false, 'an unknown post is rejected');
});

test('feedback(): a post answered before answers were recorded still exports its answer from how it was closed', () => {
  const r = rig();
  r.bot.data.posts.push({ at: NOON, key: 'card:c1', postId: 'old-yes', involve: 'ask', fingerprint: 'f1', closed: 'yes' });
  r.bot.data.posts.push({ at: NOON, key: 'card:c2', postId: 'old-no', involve: 'ask', fingerprint: 'f2', closed: 'no' });
  r.bot.data.posts.push({ at: NOON, key: 'card:c3', postId: 'withdrawn', involve: 'ask', fingerprint: 'f3', closed: 'withdrawn' });
  const by = Object.fromEntries(r.bot.feedback().map((x) => [x.postId, x.answer]));
  assert.deepEqual(by, { 'old-yes': 'yes', 'old-no': 'no', withdrawn: null });
});

test('checkIgnored: a post with no reaction, still open, 48h+ old offers "Seltener so etwas?" once, never again', async () => {
  const r = rig();
  r.bot.data.posts.push({ at: NOON, key: 'card:c1', postId: 'p1', involve: 'ask', fingerprint: 'f1', cardId: 'c1', match: { types: ['turn.ask'] } });
  r.posted.add('p1');
  assert.equal(await r.bot.checkIgnored(), 0, 'not old enough yet');
  r.advance(IGNORE_AFTER_MS - 1);
  assert.equal(await r.bot.checkIgnored(), 0, 'still one ms short');
  r.advance(2);
  assert.equal(await r.bot.checkIgnored(), 1, 'now due');
  assert.equal(r.posts.length, 1, 'the nudge itself is posted through the normal pipeline');
  assert.match(r.posts[0].message, /Seltener so etwas/);
  assert.equal(r.posts[0].involve, 'ask');
  const p1 = r.bot.post('p1');
  assert.ok(p1.ignoredAt > 0);
  const nudgeId = [...r.posted].find((id) => id !== 'p1');
  const nudge = r.bot.post(nudgeId);
  assert.ok(nudge.nudge, 'the nudge post is flagged so it is never itself swept');
  // Never again for the same post, even much later.
  r.advance(IGNORE_AFTER_MS * 10);
  assert.equal(await r.bot.checkIgnored(), 0, 'no repeat-nag for p1');
  // The nudge post itself, despite being just as old and unreacted, is excluded from the sweep.
  assert.equal(r.bot.feedback().length, 1, 'the nudge is excluded from the feedback export');
});

test('checkIgnored: skips a post the user already reacted to, answered, or that left the feed some other way', async () => {
  const r = rig();
  r.bot.data.posts.push({ at: NOON, key: 'card:reacted', postId: 'reacted', involve: 'ask', fingerprint: 'f-reacted', cardId: 'r' });
  r.bot.data.posts.push({ at: NOON, key: 'card:closed', postId: 'closed', involve: 'ask', fingerprint: 'f-closed', cardId: 'cl', closed: 'yes' });
  r.bot.data.posts.push({ at: NOON, key: 'card:gone', postId: 'gone', involve: 'ask', fingerprint: 'f-gone', cardId: 'g' });
  r.posted.add('reacted'); r.posted.add('closed'); r.posted.add('gone');
  r.bot.react('reacted', 'up');
  r.closedExternally.add('gone'); // isPosted(gone) === false: already resolved/archived another way
  r.advance(IGNORE_AFTER_MS + 1);
  assert.equal(await r.bot.checkIgnored(), 0);
  assert.equal(r.posts.length, 0);
});

test('checkIgnored: an "ask" nudge is never held back by the daily budget', async () => {
  const r = rig({ settings: { budgetPerDay: 0 } });
  r.bot.data.posts.push({ at: NOON, key: 'card:c1', postId: 'p1', involve: 'ask', fingerprint: 'f1', cardId: 'c1' });
  r.posted.add('p1');
  r.advance(IGNORE_AFTER_MS + 1);
  assert.equal(await r.bot.checkIgnored(), 1, 'ask is budget-exempt (BUDGET_KINDS excludes it)');
  assert.equal(r.posts.length, 1);
});

test('checkIgnored: at most one nudge a day, oldest due post first, nothing older than PENDING_DAYS', async () => {
  const r = rig();
  const DAY = 24 * 3600e3;
  r.bot.data.posts.push({ at: NOON - 30 * DAY, key: 'card:ancient', postId: 'ancient', involve: 'ask', fingerprint: 'f0', cardId: 'c0' });
  r.bot.data.posts.push({ at: NOON, key: 'card:c1', postId: 'p1', involve: 'ask', fingerprint: 'f1', cardId: 'c1' });
  r.bot.data.posts.push({ at: NOON + 1000, key: 'card:c2', postId: 'p2', involve: 'ask', fingerprint: 'f2', cardId: 'c2' });
  for (const id of ['ancient', 'p1', 'p2']) r.posted.add(id);
  r.advance(IGNORE_AFTER_MS + DAY);
  assert.equal(await r.bot.checkIgnored(), 1, 'one nudge, not one per old post');
  assert.ok(r.bot.post('p1').ignoredAt, 'the oldest due post goes first');
  assert.ok(!r.bot.post('ancient').ignoredAt, 'a post older than PENDING_DAYS is never nudged');
  r.advance(3600e3);
  assert.equal(await r.bot.checkIgnored(), 0, 'the next one waits a day');
  r.advance(DAY);
  assert.equal(await r.bot.checkIgnored(), 1);
  assert.ok(r.bot.post('p2').ignoredAt);
});
