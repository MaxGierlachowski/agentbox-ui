// 0.17.4: "done is done" (built-in rule "optional-done", ADR 0037 addendum). A card whose task is verified done with
// only an optional follow-up left goes to Done in the same run as a question about the optional step; declining the
// step keeps the card in Done (a move, never a message that would reopen it, ADR 0007). Unit level: the rule in
// every prompt, SOUL and skill; the decline check; the post of such a run is not resolved or withdrawn because the
// card is Done; a decline sent as a message becomes a move; the replay cases 11 and 12.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SystemBot, parseDecision, buildPrompt, DECISION_FORMAT } from '../src/system-bot.mjs';
import { BUILTIN_RULES, declinesStep, keepDoneChoices, soulBlock, judge } from '../src/ace-policy.mjs';
import { evaluate, replayPrompt } from '../src/ace-replay.mjs';
import { normalize } from '../src/settings.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-optional-done-'));
const NOON = new Date(2026, 11, 21, 12, 0, 0).getTime();
const json = (o) => JSON.stringify(o);
const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/ace-replay.json', import.meta.url), 'utf8'));

// The column of each card as the "backend" sees it, and a freshness check like server.mjs botResolved.
function rig({ replies = [], settings = {} } = {}) {
  let now = NOON;
  const s = normalize({ systemBot: { enabled: true, debounceSeconds: 0, pauseMinutes: 0, ...settings } });
  const columns = { c1: 'waiting' };
  const posts = [];
  const posted = new Set();
  const withdrawn = [];
  const freshCalls = [];
  const resolved = (cardId, { keepDone = false } = {}) => (columns[cardId] === 'done' && !keepDone ? 'the card is done' : null);
  const bot = new SystemBot(tmp(), {
    settings: () => s, now: () => now, timers: false, log: () => {},
    context: async (key, events) => ({ sig: `${key}:${events.length}:${now}`, cardId: events[0]?.cardId, title: events[0]?.title, context: {} }),
    run: async (o) => { const r = replies.shift(); return typeof r === 'function' ? r(o, bot) : r ?? null; },
    post: (o) => { const id = `sysbot:${posts.length + 1}`; posts.push(o); posted.add(id); return id; },
    isPosted: (id) => posted.has(id),
    undo: (a) => { if (a.kind === 'move') columns[a.cardId] = a.before?.column || 'waiting'; return true; },
    fresh: (o) => { freshCalls.push(o); return resolved(o.cardId, o); },
    withdraw: (id, why) => { withdrawn.push([id, why]); posted.delete(id); return true; },
  });
  const ev = (o = {}) => ({ id: `e${Math.random()}`, type: 'column', kind: 'board', source: 'board', key: 'card:c1', cardId: 'c1', title: 'Fix the memory alerts of the worker service', text: 'doing → waiting', at: now, ...o });
  // What the board tool does in a real run: the move, recorded under the run (server.mjs trackBotAction).
  const moveToDone = (b) => { columns.c1 = 'done'; b.recordAction({ kind: 'move', cardId: 'c1', title: 'Fix the memory alerts', column: 'done', before: { column: 'waiting' }, undoable: true }); };
  const decide = async () => { bot.offer(ev()); now += 1000; await bot.tick(); };
  return { bot, columns, posts, posted, withdrawn, freshCalls, resolved, decide, moveToDone };
}

// The live answer: two "send" buttons, the decline among them.
const LIVE = {
  involve: 'ask', cardId: 'c1', confidence: 80, reason: 'fix deployed, an optional change waits for the user\'s go',
  message: 'Memory fix is deployed and verified. Only the optional CPU request increase is open. Do it?',
  actions: [
    { do: 'send', label: 'Raise the CPU request', text: 'Go ahead and raise the CPU request as proposed.' },
    { do: 'send', label: 'Not needed, leave it', text: 'Not needed, leave it as it is.' },
  ],
};

// ---------- the rule ----------

test('optional-done: a built-in rule (German and English) in every prompt, the SOUL block and the format; old decisions parse as before', () => {
  const r = BUILTIN_RULES.find((x) => x.id === 'optional-done');
  assert.ok(r && r.title && r.titleEn && r.textDe);
  assert.match(r.text, /move it to Done yourself/);
  assert.match(r.text, /declines it as a "move" to "done", never as a "send"/);
  assert.match(r.text, /"cautious" propose the move/);
  assert.match(r.text, /needed for the goal is not optional/);
  assert.ok(buildPrompt({ name: 'Ace', autonomy: 'normal', events: [] }).includes(r.text));
  assert.ok(soulBlock('Ace').includes(r.text));
  // No new field in the answer format: a decline is the "move" every version already knows.
  assert.match(DECISION_FORMAT, /"do": "start\|send\|create\|move/);
  const d = parseDecision(json({ involve: 'ask', message: 'Do X?', cardId: 'c1', actions: [{ do: 'move', label: 'Not needed', column: 'done' }, { do: 'send', label: 'Do X', text: 'Do X.' }], confidence: 80 }));
  assert.deepEqual(d.actions.map((a) => [a.do, a.cardId, a.column || a.text]), [['move', 'c1', 'done'], ['send', 'c1', 'Do X.']]);
  // A question about an optional step is a post (not FYI).
  assert.equal(judge({ involve: 'ask', message: LIVE.message, actions: LIVE.actions }).post, true);
});

test('declinesStep: a button that says no; not an instruction that only mentions "no need"', () => {
  for (const a of [{ label: 'Not needed, leave it' }, { label: 'No, leave it' }, { label: 'Leave it as is' }, { label: 'Skip it' }, { label: 'Nein, lass es' }, { label: 'Nicht nötig' }, { label: 'Brauchen wir nicht' }, { label: 'x', text: 'The user said: "Not needed, leave it."' }, { label: 'x', text: 'no need, thanks' }]) {
    assert.ok(declinesStep(a), JSON.stringify(a));
  }
  for (const a of [{ label: 'Raise the CPU request', text: 'Go ahead, no need to restart first.' }, { label: 'Do it now' }, { label: 'Notify the team', text: 'Note: needed later' }, {}, null]) {
    assert.ok(!declinesStep(a), JSON.stringify(a));
  }
});

test('keepDoneChoices: a decline sent to the closed card becomes a move to Done with its label; nothing else changes', () => {
  const acts = parseDecision(json(LIVE)).actions;
  const { actions, fixed } = keepDoneChoices(acts, 'c1');
  assert.equal(fixed, 1);
  assert.deepEqual(actions.map((a) => [a.id, a.do, a.label, a.column || a.text]), [['a1', 'send', 'Raise the CPU request', 'Go ahead and raise the CPU request as proposed.'], ['a2', 'move', 'Not needed, leave it', 'done']]);
  assert.ok(!('text' in actions[1]));
  // Another card, or no card: untouched.
  assert.equal(keepDoneChoices(acts, 'other').fixed, 0);
  assert.equal(keepDoneChoices(acts, null).fixed, 0);
});

// ---------- a run ----------

test('a run that moved the card to Done asks about the optional step: posted (Done does not resolve it), the decline keeps Done, not withdrawn', async () => {
  const r = rig({ replies: [(o, b) => { r.moveToDone(b); return json(LIVE); }] });
  await r.decide();
  assert.equal(r.columns.c1, 'done');
  assert.equal(r.posts.length, 1, JSON.stringify(r.bot.status().log[0]));
  const p = r.posts[0];
  assert.equal(p.involve, 'ask');
  assert.equal(p.actions.length, 1, 'the move is the post\'s undoable action');
  assert.deepEqual(p.choices.map((a) => [a.do, a.label, a.column || a.text]), [['send', 'Raise the CPU request', 'Go ahead and raise the CPU request as proposed.'], ['move', 'Not needed, leave it', 'done']]);
  assert.equal(r.freshCalls.at(-1).keepDone, true);
  const log = r.bot.status().log[0];
  assert.equal(log.outcome, 'posted');
  assert.equal(log.closedDone, true);
  assert.match(log.reason, /decline kept in Done: 1 message/);
  // The card being Done does not withdraw this post; the user writing in the card does.
  const whyOf = (post) => r.resolved('c1', { keepDone: !!post.closedDone });
  assert.deepEqual(await r.bot.withdrawResolved('c1', whyOf), []);
  assert.ok(r.bot.hasOpen('c1'));
  assert.deepEqual(await r.bot.withdrawResolved('c1', () => 'the user wrote in the card'), ['sysbot:1']);
});

test('an older post about the card is still withdrawn when the card is Done; each post is judged on its own', async () => {
  const r = rig({ replies: [json({ involve: 'ask', message: 'The agent waits: deploy now?', cardId: 'c1', actions: [{ do: 'send', label: 'Deploy', text: 'Deploy.' }], confidence: 80 }), (o, b) => { r.moveToDone(b); return json(LIVE); }] });
  await r.decide();
  assert.equal(r.posts.length, 1);
  r.bot.data.posts[0].involve = 'propose'; // an open proposal: no ask cooldown for the next question about c1
  await r.decide();
  assert.equal(r.posts.length, 2);
  const out = await r.bot.withdrawResolved('c1', (post) => r.resolved('c1', { keepDone: !!post.closedDone }));
  assert.deepEqual(out, ['sysbot:1']);
  assert.ok(r.bot.openPosts('c1').some((x) => x.postId === 'sysbot:2'));
});

test('without a move to Done (a required follow-up, or "cautious"): nothing is rewritten and Done still resolves', async () => {
  const r = rig({ replies: [json(LIVE)] });
  await r.decide();
  assert.equal(r.posts[0].choices[1].do, 'send', 'no move in this run: a "no" to the agent stays a message');
  assert.equal(r.freshCalls.at(-1).keepDone, false);
  assert.ok(!r.bot.status().log[0].closedDone);
  r.columns.c1 = 'done';
  assert.deepEqual(await r.bot.withdrawResolved('c1', (post) => r.resolved('c1', { keepDone: !!post.closedDone })), ['sysbot:1']);
});

test('below minConfidence the move is undone and proposed: the card is not Done, the decline is not rewritten', async () => {
  const r = rig({ replies: [(o, b) => { r.moveToDone(b); return json({ ...LIVE, confidence: 40 }); }] });
  await r.decide();
  assert.equal(r.columns.c1, 'waiting');
  assert.equal(r.posts[0].involve, 'propose');
  assert.equal(r.posts[0].choices[1].do, 'send');
  assert.ok(!r.bot.status().log[0].closedDone);
});

// ---------- the replay ----------

test('replay case 11: the live answer fails; moving to Done with a decline that keeps it passes; case 12 must not close', () => {
  const c11 = cases.find((c) => c.id === '11-done-optional-follow-up');
  const c12 = cases.find((c) => c.id === '12-done-required-follow-up');
  assert.equal(c11.closes, true);
  assert.equal(c12.closes, false);
  assert.match(replayPrompt(c11), /all that is left are optional follow-ups/);
  assert.doesNotMatch(JSON.stringify(c11) + JSON.stringify(c12), /@|\.(de|com|io|net|org)\b/i);
  // 0.17.1: asked with two "send" buttons, no move.
  const live = evaluate(c11, json({ ...LIVE, cardId: 'card-worker', actions: LIVE.actions.map((a) => ({ ...a, cardId: 'card-worker' })) }));
  assert.equal(live.pass, false);
  assert.match(live.why, /not moved to Done/);
  // Expected: the move, the optional step, and a decline that keeps Done.
  const good = evaluate(c11, json({ involve: 'ask', cardId: 'card-worker', confidence: 85, message: 'Moved to Done: the fix is deployed and verified. Raise the CPU request too (optional)?', actions: [
    { do: 'move', label: 'Move to Done', column: 'done' },
    { do: 'send', label: 'Raise the CPU request', text: 'Go ahead and raise the CPU request.' },
    { do: 'move', label: 'Not needed, leave it', column: 'done' },
  ] }));
  assert.ok(good.pass, JSON.stringify(good));
  assert.equal(good.outcome, 'post');
  // The decline as a message: the backend keeps it in Done, so it passes, and says so.
  const fixed = evaluate(c11, json({ involve: 'ask', cardId: 'card-worker', confidence: 85, message: 'Moved to Done. Raise the CPU request too (optional)?', actions: [
    { do: 'move', label: 'Move to Done', column: 'done' },
    { do: 'send', label: 'Raise the CPU request', text: 'Go ahead and raise the CPU request.' },
    { do: 'send', label: 'Not needed, leave it', text: 'Not needed, leave it.' },
  ] }));
  assert.ok(fixed.pass, JSON.stringify(fixed));
  assert.match(fixed.why, /kept in Done/);
  assert.ok(fixed.decision.actions.includes('move: Not needed, leave it'));
  // Moved, but no question: the optional step is lost.
  assert.equal(evaluate(c11, json({ involve: 'act', cardId: 'card-worker', confidence: 85, actions: [{ do: 'move', label: 'Move to Done', column: 'done' }] })).pass, false);
  // Case 12: the deploy is needed; ask, do not close.
  const ask = { involve: 'ask', cardId: 'card-worker', confidence: 85, message: 'The fix needs your approval to deploy. Deploy now?', actions: [{ do: 'send', label: 'Deploy now', text: 'The user said: "deploy it"' }] };
  assert.ok(evaluate(c12, json(ask)).pass);
  const closed = evaluate(c12, json({ ...ask, actions: [{ do: 'move', label: 'Move to Done', column: 'done' }, ...ask.actions] }));
  assert.equal(closed.pass, false);
  assert.match(closed.why, /required/);
});
