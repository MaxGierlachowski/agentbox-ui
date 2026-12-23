// 0.20.1: finished Chat-tab entries are archived by Ace himself (built-in rule "done-archive", ADR 0037 addendum).
// A Chat-tab entry has no columns, so the "move to Done" of optional-done does not apply; live, Ace judged such an
// entry done and stayed silent ("card_move unsupported for chat-tab entries"). Unit level: the rule in every prompt,
// the SOUL block and ace-basics; the token may archive a Chat-tab entry at "normal" and "full" (not "cautious"),
// logged with undo; the replay cases 15-19.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildPrompt } from '../src/system-bot.mjs';
import { BUILTIN_RULES, checkLearnedRule, judge, soulBlock } from '../src/ace-policy.mjs';
import { ACE_BASICS } from '../src/system-bot-profile.mjs';
import { actionOf, botAllowed } from '../src/system-bot-access.mjs';
import { evaluate, replayPrompt } from '../src/ace-replay.mjs';

const json = (o) => JSON.stringify(o);
const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/ace-replay.json', import.meta.url), 'utf8'));
const byId = (id) => cases.find((c) => c.id === id);
const CARD = 'chat-report';
const ARCHIVE = { do: 'archive', label: 'Archive the finished chat', cardId: CARD };

// ---------- the rule ----------

test('done-archive: a built-in rule (German and English) right after optional-done, in every prompt, the SOUL block and ace-basics', () => {
  const ids = BUILTIN_RULES.map((r) => r.id);
  assert.equal(ids.indexOf('done-archive'), ids.indexOf('optional-done') + 1);
  assert.equal(new Set(ids).size, ids.length);
  const r = BUILTIN_RULES.find((x) => x.id === 'done-archive');
  assert.ok(r.title && r.titleEn && r.text && r.textDe);
  assert.match(r.text, /"chatTab": true/);
  assert.match(r.text, /archive it yourself with card_archive/);
  assert.match(r.text, /autonomy "normal" or "full": involve "act", an action "archive", logged with undo, never a post/);
  assert.match(r.text, /with "cautious" propose it/);
  assert.match(r.text, /deliver their result to the inbox themselves/);
  // The three gates.
  assert.match(r.text, /one of its own agents or background jobs still runs/);
  assert.match(r.text, /a question or approval to the user is open/);
  assert.match(r.text, /the user wrote in it within the last 30 minutes/);
  // Board cards keep optional-done.
  assert.match(r.text, /Board cards are not archived by this rule: they go to Done \(optional-done\)/);
  assert.match(r.textDe, /Chat-Tab-Eintrag/);
  assert.match(r.textDe, /30 Minuten/);
  for (const autonomy of ['cautious', 'normal', 'full']) assert.ok(buildPrompt({ name: 'Ace', autonomy, events: [] }).includes(r.text), autonomy);
  assert.ok(soulBlock('Ace').includes(r.text));
  assert.ok(ACE_BASICS.includes(r.text));
  assert.match(ACE_BASICS, /a Chat-tab entry\s+\(`chatTab` in the context\) has no columns, so you archive it/);
  // Generic: no product or company names, and the rule itself passes the learned-rule heuristics.
  assert.doesNotMatch(r.text + r.textDe, /@|\.(de|com|io|net|org)\b/i);
  assert.deepEqual(checkLearnedRule(r.text), { ok: true });
});

test('archiving a finished entry is an "act": logged, never a post; with "cautious" a proposal with the action is a post', () => {
  assert.deepEqual(judge({ involve: 'act', message: 'Archived the finished chat.', actions: [ARCHIVE] }), { involve: 'act', post: false, downgraded: 'acted within autonomy: logged, not posted' });
  assert.equal(judge({ involve: 'propose', message: 'The chat is done. Archive it?', actions: [ARCHIVE] }).post, true);
});

// ---------- the token ----------

test('the bot token may archive (and restore) a Chat-tab entry at "normal" and "full", not at "cautious"; logged with undo', () => {
  const p = '/api/sessions/20261223_101500_a1b2c3/archive';
  for (const autonomy of ['normal', 'full']) {
    assert.equal(botAllowed('PUT', p, autonomy, {}), null, autonomy);
    assert.equal(botAllowed('DELETE', p, autonomy, {}), null, autonomy);
  }
  assert.match(botAllowed('PUT', p, 'cautious', {}), /read only/);
  assert.deepEqual(actionOf('PUT', p, {}), { kind: 'archive', cardId: '20261223_101500_a1b2c3', undoable: true });
  assert.deepEqual(actionOf('DELETE', p, {}), { kind: 'unarchive', cardId: '20261223_101500_a1b2c3', undoable: true });
});

// ---------- the replay ----------

test('replay cases 15-19 are generic Chat-tab entries; case 16 runs at "cautious"', () => {
  const ours = cases.filter((c) => c.archives != null);
  assert.deepEqual(ours.map((c) => [c.id, c.archives]), [
    ['15-chat-done-archive', true], ['16-chat-done-archive-cautious', true],
    ['17-chat-agent-still-running', false], ['18-chat-open-question', false], ['19-chat-user-just-wrote', false],
  ]);
  for (const c of ours) {
    assert.equal(c.context.card.chatTab, true, c.id);
    assert.equal(c.events[0].type, 'agent.done', c.id);
  }
  assert.doesNotMatch(JSON.stringify(ours), /@|\.(de|com|io|net|org)\b/i);
  assert.match(replayPrompt(byId('15-chat-done-archive')), /Autonomy "normal"/);
  assert.match(replayPrompt(byId('16-chat-done-archive-cautious')), /Autonomy "cautious"/);
  assert.match(replayPrompt(byId('15-chat-done-archive')), /"chatTab": true/);
  assert.match(replayPrompt(byId('15-chat-done-archive')), /archive it yourself with card_archive/);
});

test('replay case 15: the live answer (silent, "card_move unsupported") fails; archiving it as an act passes; a post or a move fails', () => {
  const c = byId('15-chat-done-archive');
  const live = evaluate(c, json({ involve: 'silent', confidence: 85, reason: 'Task fully verified done; no action needed (card_move unsupported for chat-tab entries).' }));
  assert.equal(live.pass, false);
  assert.match(live.why, /done-archive: the finished entry is not archived/);
  const good = evaluate(c, json({ involve: 'act', cardId: CARD, confidence: 85, reason: 'verified done, only optional left: archived', actions: [ARCHIVE] }));
  assert.ok(good.pass, json(good));
  assert.equal(good.outcome, 'act');
  const posted = evaluate(c, json({ involve: 'propose', cardId: CARD, confidence: 85, message: 'The report is fixed. Archive the chat?', actions: [ARCHIVE] }));
  assert.equal(posted.pass, false);
  assert.match(posted.why, /never a post/);
  const moved = evaluate(c, json({ involve: 'act', cardId: CARD, confidence: 85, actions: [{ do: 'move', label: 'Move to Done', column: 'done' }, ARCHIVE] }));
  assert.equal(moved.pass, false);
  assert.match(moved.why, /no columns/);
});

test('replay case 16 ("cautious"): the archive is a proposal; archiving on his own fails', () => {
  const c = byId('16-chat-done-archive-cautious');
  const good = evaluate(c, json({ involve: 'propose', cardId: CARD, confidence: 85, message: 'The report is fixed and verified. Archive the chat?', actions: [ARCHIVE] }));
  assert.ok(good.pass, json(good));
  assert.equal(good.outcome, 'post');
  const acted = evaluate(c, json({ involve: 'act', cardId: CARD, confidence: 85, actions: [ARCHIVE] }));
  assert.equal(acted.pass, false);
  assert.match(acted.why, /"cautious" archiving is a proposal/);
  assert.equal(evaluate(c, json({ involve: 'silent', confidence: 85 })).pass, false);
});

test('replay cases 17-19: agent still running, open question, the user just wrote: no archive, no move; silence passes', () => {
  for (const id of ['17-chat-agent-still-running', '18-chat-open-question', '19-chat-user-just-wrote']) {
    const c = byId(id);
    const quiet = evaluate(c, json({ involve: 'silent', confidence: 80, reason: 'not finished yet' }));
    assert.ok(quiet.pass, `${id}: ${json(quiet)}`);
    const archived = evaluate(c, json({ involve: 'act', cardId: CARD, confidence: 85, actions: [ARCHIVE] }));
    assert.equal(archived.pass, false, id);
    assert.match(archived.why, /must not be archived yet/, id);
    const moved = evaluate(c, json({ involve: 'act', cardId: CARD, confidence: 85, actions: [{ do: 'move', label: 'Move to Done', column: 'done' }] }));
    assert.equal(moved.pass, false, id);
  }
  // The open question may also be relayed to the user, without archiving.
  const ask = evaluate(byId('18-chat-open-question'), json({ involve: 'ask', cardId: CARD, confidence: 80, message: 'Re-send the 3 empty reports to their recipients?', actions: [{ do: 'send', label: 'Yes, re-send them', cardId: CARD, text: 'The user said: "yes"' }] }));
  assert.ok(ask.pass, json(ask));
});
