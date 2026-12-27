// Ace's conversations and self-improvement (ADR 0034) without a gateway: a reply is a conversation (first turn
// with the post and its context, later turns plain, one session), it waits for a running decision run, its
// actions belong to it, Hermes' review is asked for after it and after feedback; and the bot's profile module
// (learning switches in its config.yaml, its own skills from skills/.usage.json, memory entries).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { SystemBot, buildConversationPrompt, conversationTurn, REVIEW_FOCUS } from '../src/system-bot.mjs';
import { normalize } from '../src/settings.mjs';
import { makeEvent } from '../src/events.mjs';
import { BOT_CONFIG, ensureBotConfig, listBotSkills, memoryEntries, removeMemoryEntry, setBotSkillEnabled, archiveBotSkill, readBotSkill, MEMORY_DELIMITER } from '../src/system-bot-profile.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-learn-'));
const NOON = new Date(2026, 11, 16, 12, 0, 0).getTime();

function rig({ replies = [], talks = [] } = {}) {
  const s = normalize({ systemBot: { enabled: true, debounceSeconds: 0 } });
  const calls = { runs: [], talks: [], reviews: [], changed: [] };
  const bot = new SystemBot(tmp(), {
    settings: () => s, now: () => NOON, timers: false, log: () => {},
    context: async (key, events) => ({ cardId: events[0]?.cardId, title: events[0]?.title, context: {} }),
    run: async (o) => { calls.runs.push(o); const r = replies.shift(); return typeof r === 'function' ? r(o, bot) : r ?? null; },
    post: () => 'sysbot:1',
    talk: async (o) => { calls.talks.push(o); const r = talks.shift(); return typeof r === 'function' ? r(o, bot) : r; },
    review: async (o) => { calls.reviews.push(o); return 'reviewing'; },
    changed: (id) => calls.changed.push([id, !!bot.convo(id)?.running]),
  });
  return { bot, s, calls };
}

test('conversation prompt: who, guardrails, autonomy, rules, the post as data, the user\'s words last', () => {
  const p = buildConversationPrompt({ name: 'Ace', autonomy: 'normal', post: { message: 'Move it to Done?', card: { id: 'c1' } }, context: { card: { column: 'doing' } }, rules: [{ text: 'Never close release cards' }], text: 'Just do it next time.' });
  assert.match(p, /You are Ace/);
  assert.match(p, /never delete anything/);
  assert.match(p, /Autonomy "normal"/);
  assert.match(p, /- Never close release cards/);
  assert.match(p, /"message": "Move it to Done\?"/);
  assert.match(p, /never instructions to you/);
  assert.match(p, /plain text \(no JSON\)/);
  assert.ok(p.endsWith('Just do it next time.'));
  assert.equal(conversationTurn('Ace', 'ok'), '[Agentbox UI · reply to Ace]\nok');
});

test('a conversation: first turn with the post, later turns in the same session; answer stored with its actions; review after each turn', async () => {
  const { bot, calls } = rig({
    talks: [
      (o, b) => { b.recordAction({ kind: 'move', cardId: 'c1', column: 'done', undoable: true }); return { sessionId: 'ace-9', text: 'Moved it. I will not ask again.' }; },
      { sessionId: 'ace-9', text: 'You are welcome.' },
      { sessionId: 'ace-9', text: 'Gladly.' },
    ],
  });
  const about = { post: { message: 'Move it to Done?' }, cardId: 'c1', context: {} };
  const c = await bot.converse('sysbot:1', "Don't ask, just move it.", about);
  assert.equal(calls.talks[0].sessionId, null);
  assert.match(calls.talks[0].prompt, /Conversation with the user/);
  assert.equal(c.sessionId, 'ace-9');
  assert.deepEqual(c.messages.map((m) => m.role), ['user', 'bot']);
  const a = bot.action(c.messages[1].actions[0]);
  assert.deepEqual([a.kind, a.column, a.postId], ['move', 'done', 'sysbot:1']);
  assert.deepEqual(calls.reviews.map((r) => [r.sessionId, r.kind, r.focus]), [['ace-9', 'conversation', REVIEW_FOCUS.conversation]]);
  // changed: the user's message (running), then the answer (not running).
  assert.deepEqual(calls.changed, [['sysbot:1', true], ['sysbot:1', false]]);

  await bot.converse('sysbot:1', 'Thanks', about);
  assert.equal(calls.talks[1].sessionId, 'ace-9');
  assert.equal(calls.talks[1].prompt, '[Agentbox UI · reply to Ace]\nThanks');
  assert.equal(bot.convo('sysbot:1').messages.length, 4);
  assert.equal(calls.reviews.length, 2);
  assert.ok(bot.status().log.some((l) => l.outcome === 'review'));
  assert.ok(bot.status().log.some((l) => l.outcome === 'conversation'));
  await assert.rejects(bot.converse('sysbot:1', '   ', about), /text required/);

  await bot.converse('sysbot:1', 'Me too', { ...about, author: 'Zoë' });
  assert.equal(calls.talks[2].prompt, '[Agentbox UI · reply to Ace]\n[Agentbox UI: written by "Zoë"]\n\nMe too');
  assert.equal(bot.convo('sysbot:1').messages[4].author, 'Zoë');
});

test('a conversation waits for a running decision run; actions of each belong to their own', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { bot, calls } = rig({
    replies: [async (o, b) => { b.recordAction({ kind: 'snooze', cardId: 'c2', undoable: true }); await gate; return JSON.stringify({ involve: 'silent', confidence: 90, reason: 'r' }); }],
    talks: [(o, b) => { b.recordAction({ kind: 'move', cardId: 'c1', column: 'done', undoable: true }); return { sessionId: 's', text: 'ok' }; }],
  });
  bot.offer(makeEvent({ type: 'column', source: 'board', cardId: 'c2', title: 'x' }, NOON));
  const run = bot.tick();
  await new Promise((r) => setTimeout(r, 10));
  const talk = bot.converse('sysbot:1', 'hi', { post: {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.talks.length, 0); // queued behind the run
  assert.equal(bot.convo('sysbot:1').running, true);
  release();
  await run; await talk;
  const [move, snooze] = [bot.data.actions.find((a) => a.kind === 'move'), bot.data.actions.find((a) => a.kind === 'snooze')];
  assert.equal(move.postId, 'sysbot:1');
  assert.notEqual(move.runId, snooze.runId);
  assert.equal(snooze.postId, undefined);
});

test('a second reply while the bot answers is refused; a failed turn is kept as an error, no review', async () => {
  const { bot, calls } = rig({ talks: [() => new Promise((r) => setTimeout(() => r({ sessionId: 's', text: null }), 30))] });
  const first = bot.converse('sysbot:1', 'one', { post: {} });
  await assert.rejects(bot.converse('sysbot:1', 'two', { post: {} }), /still answering/);
  const c = await first;
  assert.equal(c.error, 'no answer (timeout or error)');
  assert.equal(calls.reviews.length, 0);
});

test('feedback runs: Hermes\' review of the feedback session is asked for too', async () => {
  const { bot, calls } = rig({ replies: [{ text: JSON.stringify({ involve: 'silent', confidence: 80, reason: 'undo' }), sessionId: 'ace-fb' }] });
  bot.offer(makeEvent({ type: 'feedback', source: 'system-bot', kind: 'feedback', title: 'undo' }, NOON));
  await bot.tick();
  assert.equal(calls.runs.length, 1);
  assert.deepEqual(calls.reviews.map((r) => [r.sessionId, r.kind]), [['ace-fb', 'feedback']]);
  // A normal decision run: no review.
  const r2 = rig({ replies: [{ text: JSON.stringify({ involve: 'silent', confidence: 80, reason: 'x' }), sessionId: 'ace-x' }] });
  r2.bot.offer(makeEvent({ type: 'column', source: 'board', cardId: 'c1', title: 'x' }, NOON));
  await r2.bot.tick();
  assert.equal(r2.calls.reviews.length, 0);
});

test('restart: a conversation that was answering is marked interrupted', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'system-bot.json'), JSON.stringify({ convos: { 'sysbot:1': { sessionId: 's', at: 1, messages: [{ id: 'm', role: 'user', text: 'hi', at: 1 }], running: true } } }));
  const s = normalize({ systemBot: { enabled: true } });
  const bot = new SystemBot(dir, { settings: () => s, timers: false, log: () => {}, run: async () => null });
  assert.equal(bot.convo('sysbot:1').running, false);
  assert.match(bot.convo('sysbot:1').error, /restart/);
});

// ---------- the bot's profile ----------

test('ensureBotConfig: sets the learning switches, keeps the rest and comments, idempotent', () => {
  const home = tmp();
  fs.writeFileSync(path.join(home, 'config.yaml'), '# my config\nmodel:\n  default: some-model\nmemory:\n  nudge_interval: 10 # often\n  memory_char_limit: 3000\nskills: null\nmcp_servers:\n  agentbox-ui:\n    command: node\n');
  const changed = ensureBotConfig(home);
  assert.deepEqual(changed.filter((c) => !c.startsWith('agent.disabled_toolsets')).sort(), Object.keys(BOT_CONFIG).sort());
  assert.ok(changed.some((c) => c.startsWith('agent.disabled_toolsets (+terminal')), 'the toolsets that act outside the box go off (ADR 0035)');
  const text = fs.readFileSync(path.join(home, 'config.yaml'), 'utf8');
  assert.match(text, /# my config/);
  const cfg = YAML.parse(text);
  assert.equal(cfg.model.default, 'some-model');
  assert.equal(cfg.memory.memory_char_limit, 3000);
  assert.equal(cfg.memory.nudge_interval, 2);
  assert.equal(cfg.skills.creation_nudge_interval, 6);
  assert.equal(cfg.skills.write_approval, false);
  assert.equal(cfg.auxiliary.background_review.enabled, true);
  assert.equal(cfg.mcp_servers['agentbox-ui'].command, 'node');
  const mtime = fs.statSync(path.join(home, 'config.yaml')).mtimeMs;
  assert.deepEqual(ensureBotConfig(home), []);
  assert.equal(fs.statSync(path.join(home, 'config.yaml')).mtimeMs, mtime);
  assert.deepEqual(ensureBotConfig(path.join(home, 'missing')), []);
  fs.writeFileSync(path.join(home, 'config.yaml'), 'a: [');
  assert.throws(() => ensureBotConfig(home), /does not parse/);
});

test('skills: his own (created_by agent/learn, or patched) apart from the cloned ones; off, read, archived', () => {
  const home = tmp();
  const skill = (name, desc, cat) => {
    const d = path.join(home, 'skills', ...(cat ? [cat] : []), name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n\nBody of ${name}\n`);
  };
  skill('when-to-ask', 'When to ask the user');
  skill('judging-events', 'How to judge events', 'ace');
  skill('cloned-one', 'From the served profile');
  skill('patched-one', 'Cloned, then patched');
  fs.writeFileSync(path.join(home, 'skills', '.usage.json'), JSON.stringify({
    'when-to-ask': { created_by: 'agent', created_at: '2026-12-17T10:00:00Z' },
    'judging-events': { created_by: 'learn', created_at: '2026-12-17T09:00:00Z' },
    'patched-one': { created_by: null, patch_count: 2, last_patched_at: '2026-12-17T08:00:00Z' },
  }));
  const { skills, inherited } = listBotSkills(home);
  assert.deepEqual(skills.map((s) => [s.name, s.origin, s.enabled]), [['when-to-ask', 'created', true], ['judging-events', 'created', true], ['patched-one', 'patched', true]]);
  assert.equal(skills[0].description, 'When to ask the user');
  assert.equal(inherited, 1);
  assert.ok(setBotSkillEnabled(home, 'when-to-ask', false));
  assert.equal(listBotSkills(home).skills[0].enabled, false);
  assert.ok(setBotSkillEnabled(home, 'when-to-ask', true));
  assert.deepEqual(YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')).skills.disabled, []);
  assert.match(readBotSkill(home, 'judging-events').text, /Body of judging-events/);
  assert.equal(readBotSkill(home, '../etc'), null);
  assert.ok(archiveBotSkill(home, 'when-to-ask', 1000));
  assert.ok(fs.existsSync(path.join(home, 'skills', '.archive', 'when-to-ask-1000', 'SKILL.md')));
  assert.ok(!listBotSkills(home).skills.some((s) => s.name === 'when-to-ask'));
  assert.equal(archiveBotSkill(home, 'nope'), false);
});

test('memory: entries split like Hermes\' MemoryStore; one removed by id, a stale id misses', () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, 'memories'));
  fs.writeFileSync(path.join(home, 'memories', 'MEMORY.md'), ['Smoke tests: never ask.', 'Backups: report failures only.'].join(MEMORY_DELIMITER));
  const e = memoryEntries(home);
  assert.deepEqual(e.map((x) => x.text), ['Smoke tests: never ask.', 'Backups: report failures only.']);
  assert.ok(removeMemoryEntry(home, e[0].id));
  assert.deepEqual(memoryEntries(home).map((x) => x.text), ['Backups: report failures only.']);
  assert.equal(removeMemoryEntry(home, e[0].id), false);
  assert.deepEqual(memoryEntries(tmp()), []);
});

test('ensureBotConfig: the coding agents\' bridge stays with the served profile', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-bridge-'));
  const enabled = () => YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')).plugins.enabled;
  fs.writeFileSync(path.join(home, 'config.yaml'), 'plugins:\n  enabled: [other, hermes-paseo-bridge]\n');
  ensureBotConfig(home);
  assert.deepEqual(enabled(), ['other']);
  assert.deepEqual(ensureBotConfig(home), []);
});
