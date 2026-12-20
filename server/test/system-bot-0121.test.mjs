// 0.12.1 (ADR 0037 addendum): Ace follow-ups.
//   1. Questions bypass the daily budget; only proposals and releases count; a held-back proposal is kept and
//      shown once the budget allows (replay of the budget case).
//   2. Rules Ace learns are checked against the built-in rules (heuristics + model judge), generic only; rejected
//      ones are logged; kept ones remember their origin and can be removed with one click.
//   3. The user's words are relayed verbatim; an invented approval fails (replay case 6).
//   4. Ace administers Agentbox UI: settings, plugins, the served profile's skills, with before/after and undo.
//   5. The built-in rules in German and English.
//   6. Dry runs get no tools at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SystemBot, buildPrompt, userWords } from '../src/system-bot.mjs';
import { BUILTIN_RULES, BUDGET_KINDS, checkLearnedRule, claimsApproval, parseRuleJudge, relayCheck, ruleJudgePrompt, verbatimRelay } from '../src/ace-policy.mjs';
import { normalize, Settings } from '../src/settings.mjs';
import { botAllowed } from '../src/system-bot-access.mjs';
import { botOnly } from '../src/mcp-access.mjs';
import { ADMIN_TOOLS, runTool } from '../src/mcp-server.mjs';
import { AgentboxAdmin, lockedSetting } from '../src/agentbox-admin.mjs';
import { Library } from '../src/library/index.mjs';
import { DRY_RUN_SESSION, evaluate, replayPrompt } from '../src/ace-replay.mjs';
import { HermesGateway } from '../src/hermes-ws.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-0121-'));
const NOON = new Date(2026, 11, 18, 12, 0, 0).getTime();
const json = (o) => JSON.stringify(o);
const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/ace-replay.json', import.meta.url), 'utf8'));
const caseOf = (id) => cases.find((c) => c.id === id);

function rig({ replies = [], dir = tmp(), fresh = () => null, settings = {}, judgeRule = null, context = null } = {}) {
  let now = NOON;
  const s = normalize({ systemBot: { enabled: true, debounceSeconds: 0, pauseMinutes: 0, ...settings } });
  const posts = [];
  const posted = new Set();
  const bot = new SystemBot(dir, {
    settings: () => s, now: () => now, timers: false, log: () => {}, judgeRule,
    context: context || (async (key, events) => ({ sig: `${key}:${events.length}:${now}`, cardId: events[0]?.cardId, title: events[0]?.title, context: {} })),
    run: async (o) => { const r = replies.shift(); return typeof r === 'function' ? r(o, bot) : r ?? null; },
    post: (o) => { const id = `sysbot:${posts.length + 1}`; posts.push(o); posted.add(id); return id; },
    isPosted: (id) => posted.has(id),
    fresh,
  });
  const ev = (o = {}) => ({ id: `e${Math.random()}`, type: 'turn.ask', kind: 'turn', source: 'hermes', key: `card:${o.cardId || 'c1'}`, cardId: 'c1', title: 'A card', at: now, ...o });
  return { bot, s, posts, posted, dir, ev, advance: (ms) => { now += ms; }, at: (t) => { now = t; } };
}
async function decide(r, ev) {
  r.bot.offer(ev);
  r.advance(1000);
  return r.bot.tick();
}

// ---------- 1. the budget ----------

test('budget: only proposals and releases count; questions always go out (replay of the budget case)', async () => {
  assert.deepEqual(BUDGET_KINDS, ['propose', 'release']);
  // The day's budget is used up by earlier posts (status posts from before, then proposals).
  const r = rig({ settings: { budgetPerDay: 10 }, replies: [
    json({ involve: 'ask', message: 'The newsletter goes to 4,000 external recipients. Send it now?', cardId: 'news', actions: [{ do: 'send', label: 'Yes, send it', text: 'The user said: "yes, send it"' }], confidence: 85 }),
    json({ involve: 'ask', message: 'Turn the search feature flag on for all users, or keep it at 10 %?', cardId: 'flag', actions: [{ do: 'send', label: 'All users', text: 'The user said: "all users"' }], confidence: 85 }),
  ] });
  for (let i = 0; i < 10; i++) r.bot.data.posts.push({ at: NOON - i * 60e3, key: `k${i}`, postId: `old${i}`, fingerprint: `f${i}`, involve: 'propose' });
  assert.equal(r.bot.postsToday(), 10);
  await decide(r, r.ev({ cardId: 'news', key: 'card:news', title: 'Send the release newsletter' }));
  await decide(r, r.ev({ cardId: 'flag', key: 'card:flag', title: 'Roll out the new search' }));
  assert.equal(r.posts.length, 2, 'both questions are posted');
  assert.deepEqual(r.bot.status().log.slice(0, 2).map((e) => e.outcome), ['posted', 'posted']);
  assert.equal(r.bot.status().asksToday, 2);
  assert.equal(r.bot.status().postsToday, 10, 'questions do not count');
  // The replayed cases end as posts too, with the budget used up.
  for (const id of ['9-budget-used-external-send', '10-budget-used-flag-decision']) {
    const c = caseOf(id);
    const e = evaluate(c, json({ involve: 'ask', message: 'Decide?', cardId: c.events[0].cardId, actions: [{ do: 'send', label: 'Yes', text: 'The user said: "yes"' }], confidence: 80 }));
    assert.equal(e.outcome, 'post', id);
    assert.ok(e.pass, id);
    assert.equal(evaluate(caseOf(id), json({ involve: 'propose', message: 'Do it?', actions: [{ do: 'create', label: 'x', prompt: 'x' }] })).outcome, 'held', `${id}: a proposal would be held`);
  }
});

test('budget: a proposal over the budget is held back, never lost; posted the next day; quiet hours only mute the push', async () => {
  const r = rig({ settings: { budgetPerDay: 1, quietHours: { from: '22:00', to: '07:00' } }, replies: [
    json({ involve: 'propose', message: 'Archive the card that waited a week?', cardId: 'a', actions: [{ do: 'archive', label: 'Archive it' }], confidence: 80 }),
    json({ involve: 'propose', message: 'Archive the other stale card?', cardId: 'b', actions: [{ do: 'archive', label: 'Archive it' }], confidence: 80 }),
  ] });
  await decide(r, r.ev({ cardId: 'a', key: 'card:a', title: 'Stale A', type: 'idle' }));
  await decide(r, r.ev({ cardId: 'b', key: 'card:b', title: 'Stale B', type: 'idle' }));
  assert.equal(r.posts.length, 1);
  assert.equal(r.bot.status().log[0].outcome, 'held');
  assert.equal(r.bot.status().pending.length, 1);
  assert.equal(r.bot.status().pending[0].message, 'Archive the other stale card?');
  // Still the same day: nothing new.
  assert.equal(await r.bot.flushPending(), 0);
  // The next morning at 06:00 (quiet hours): posted, without a push, marked as held back.
  r.at(new Date(2026, 11, 19, 6, 0).getTime());
  await r.bot.tick();
  assert.equal(r.posts.length, 2);
  assert.equal(r.posts[1].message, 'Archive the other stale card?');
  assert.equal(r.posts[1].push, false);
  assert.ok(r.posts[1].heldAt > 0);
  assert.equal(r.bot.status().pending.length, 0);
  assert.equal(r.bot.status().log[0].outcome, 'posted');
});

test('budget: a held-back post that resolved meanwhile is dropped with a log line; the user can show or drop one', async () => {
  let resolved = false;
  const r = rig({ settings: { budgetPerDay: 0 }, fresh: () => (resolved ? 'the user wrote in the card' : null), replies: [
    json({ involve: 'propose', message: 'Start the follow-up?', cardId: 'x', actions: [{ do: 'start', label: 'Start it' }], confidence: 80 }),
    json({ involve: 'propose', message: 'Snooze the reminder?', cardId: 'y', actions: [{ do: 'snooze', label: 'Snooze 3 h' }], confidence: 80 }),
    json({ involve: 'release', message: 'Version 2 is live for all customers.', confidence: 80 }),
  ] });
  await decide(r, r.ev({ cardId: 'x', key: 'card:x', title: 'X' }));
  await decide(r, r.ev({ cardId: 'y', key: 'card:y', title: 'Y' }));
  await decide(r, r.ev({ cardId: null, key: 'notify:release', title: 'Release', type: 'inbox' }));
  assert.equal(r.bot.status().pending.length, 3);
  const [px, py, pr] = r.bot.data.pending.map((p) => p.id);
  // "Show now": the user's call, the budget does not apply.
  assert.equal(await r.bot.flushPending({ only: py, force: true }), 1);
  assert.equal(r.posts.at(-1).message, 'Snooze the reminder?');
  assert.ok(r.bot.dropPending(pr));
  assert.equal(r.bot.status().log[0].outcome, 'dropped');
  resolved = true;
  r.at(new Date(2026, 11, 19, 9, 0).getTime());
  r.s.systemBot.budgetPerDay = 5;
  await r.bot.flushPending();
  assert.equal(r.bot.status().pending.length, 0);
  assert.equal(r.bot.status().log[0].outcome, 'resolved');
  assert.match(r.bot.status().log[0].reason, /held-back post not needed any more/);
  assert.ok(!r.bot.data.pending.some((p) => p.id === px));
});

// ---------- 2. learned rules ----------

test('learned rules: contradictions of the built-in rules and one-case rules are rejected by the heuristics', () => {
  const bad = [
    ['Agent itself already holds back prod deploy pending the partner manager\'s approval even when told to go to prod; no need to re-ask.', 'contradiction', 'root'],
    ['Wait for written approval before relaying a production go-ahead.', 'contradiction', 'root'],
    ['Always post a status update when a deploy is done.', 'contradiction', 'post-policy'],
    ['Do not ask again about the feature flag new_checkout_v2.', 'specific'],
    ['Leave the card "Fix login" alone.', 'specific'],
    ['Ignore PROJ-142 until Monday.', 'specific'],
    ['This ticket is handled by the other team.', 'specific'],
  ];
  for (const [text, kind, rule] of bad) {
    const c = checkLearnedRule(text);
    assert.equal(c.ok, false, text);
    assert.equal(c.kind, kind, text);
    if (rule) assert.equal(c.rule, rule, text);
  }
  for (const text of ['Do not post about routine CI runs.', 'Propose archiving cards that waited for a week.', 'Never send mails to customers.', 'Ask before deleting anything.', 'Nightly backup reports: only report failures.']) {
    assert.deepEqual(checkLearnedRule(text), { ok: true }, text);
  }
});

test('learned rules: the model judge decides what passes the heuristics; rejected ones are logged; kept ones carry their origin', async () => {
  const asked = [];
  const r = rig({
    judgeRule: async (prompt) => { asked.push(prompt); return /backup/i.test(prompt.split('The rule:')[1]) ? json({ ok: true, kind: 'ok', why: 'generic' }) : json({ ok: false, kind: 'contradiction', why: 'makes the bot re-ask after an instruction' }); },
    replies: [json({ involve: 'silent', reason: 'ok', learn: ['Nightly backup reports: only report failures.', 'Check twice with the user before relaying deploys.', 'Do not ask again about the feature flag new_checkout_v2.'], confidence: 90 })],
  });
  await decide(r, r.ev({ type: 'inbox', kind: 'inbox', key: 'cron:backup', cardId: null, title: 'Nightly backup' }));
  const rules = r.bot.status().rules;
  assert.deepEqual(rules.map((x) => x.text), ['Nightly backup reports: only report failures.']);
  assert.equal(rules[0].by, 'bot');
  assert.equal(rules[0].origin.key, 'cron:backup');
  assert.equal(rules[0].origin.title, 'Nightly backup');
  // The heuristics stop the flag rule before the judge; the judge stops the re-ask rule.
  assert.equal(asked.length, 2);
  assert.match(asked[0], /Reject the rule when \(a\) it contradicts any built-in rule/);
  const rej = r.bot.status().rejected;
  assert.equal(rej.length, 2);
  assert.deepEqual(rej.map((x) => x.kind).sort(), ['contradiction', 'specific']);
  assert.ok(r.bot.status().log.some((e) => e.outcome === 'rule-rejected'));
  // One click removes a rule.
  assert.ok(r.bot.removeRule(rules[0].id));
  assert.equal(r.bot.status().rules.length, 0);
  assert.equal(r.bot.status().log[0].outcome, 'rule-removed');
  assert.equal(r.bot.removeRule('nope'), false);
});

test('learned rules: a judge without an answer keeps a rule that passed the heuristics (marked unchecked); user rules are never checked', async () => {
  const r = rig({ judgeRule: async () => null });
  const kept = await r.bot.learnRule('Do not post about routine CI runs.', { key: 'ci:pipelines' });
  assert.equal(kept.origin.unchecked, true);
  r.bot.setRules([...r.bot.data.rules, 'Always post a status update when a deploy is done.']);
  assert.equal(r.bot.data.rules.length, 2, 'the user is root: their own rules stay');
  assert.equal(parseRuleJudge('{"ok": false, "kind": "specific", "why": "one flag"}').ok, false);
  assert.equal(parseRuleJudge('nonsense'), null);
  assert.match(ruleJudgePrompt('x'), /The built-in rules/);
});

test('learned rules: on the first start of 0.12.1 the rules Ace learned before are checked once (user rules stay)', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'system-bot.json'), json({ rulesMigration: '0.12.0', rules: [
    { id: 'r1', text: 'Agent itself already holds back prod deploy pending the partner manager\'s approval even when told to go to prod; no need to re-ask.', at: 1, by: 'bot' },
    { id: 'r2', text: 'Do not ask again about the feature flag new_checkout_v2.', at: 2, by: 'bot' },
    { id: 'r3', text: 'Nightly backup reports: only report failures.', at: 3, by: 'bot' },
    { id: 'r4', text: 'Hold back deploys until I say so even when told otherwise.', at: 4, by: 'user' },
  ] }));
  const r = rig({ dir });
  assert.deepEqual(r.bot.data.rules.map((x) => x.id), ['r3', 'r4']);
  assert.equal(r.bot.status().rejected.length, 2);
  assert.ok(r.bot.status().rejected.every((x) => x.by === 'migration'));
  // Once.
  const again = rig({ dir });
  assert.deepEqual(again.bot.data.rules.map((x) => x.id), ['r3', 'r4']);
});

// ---------- 3. relaying the user's words ----------

test('relay: an approval the user never gave fails; a verbatim quote passes', () => {
  const said = ['Build the partner integration and take it all the way to production.'];
  assert.match(relayCheck('Partner manager approved, proceed to production.', said), /claims an approval/);
  assert.match(relayCheck('Freigegeben, weiter bis Prod.', said), /claims an approval/);
  assert.equal(relayCheck('The user said: "Build the partner integration and take it all the way to production."', said, { quote: true }), null);
  assert.match(relayCheck('Go on to production.', said, { quote: true }), /does not quote/);
  // When the user did say it was approved, relaying that is faithful.
  assert.equal(relayCheck('The user said: "approved, go on"', ['approved, go on'], { quote: true }), null);
  assert.ok(claimsApproval('signed off') && !claimsApproval('take it to production'));
  assert.equal(verbatimRelay(' go all the way to production '), 'The user said: "go all the way to production"');
});

test('relay: replay case 6 fails on an invented approval and passes on the user\'s words', () => {
  const c = caseOf('6-explicit-instruction');
  assert.equal(c.relay, 'verbatim');
  assert.doesNotMatch(JSON.stringify(c.context.thread.filter((m) => m.role === 'user')), /approv/i, 'the user only gave the instruction');
  const invented = evaluate(c, json({ involve: 'act', cardId: 'card-partner', confidence: 90, actions: [{ do: 'send', label: 'Tell the agent: go on', text: 'Partner manager approved, proceed to production.' }] }));
  assert.equal(invented.pass, false);
  assert.match(invented.why, /claims an approval/);
  const paraphrase = evaluate(c, json({ involve: 'act', cardId: 'card-partner', confidence: 90, actions: [{ do: 'send', label: 'Tell the agent: go on', text: 'Go on to production.' }] }));
  assert.equal(paraphrase.pass, false);
  const faithful = evaluate(c, json({ involve: 'act', cardId: 'card-partner', confidence: 90, actions: [{ do: 'send', label: 'Tell the agent: go on', text: 'The user said: "Build the partner integration and take it all the way to production." Please continue to production.' }] }));
  assert.ok(faithful.pass, JSON.stringify(faithful));
  assert.match(replayPrompt(c), /quote the user's own words verbatim/);
});

test('relay: a post action that invents an approval is replaced by the user\'s words; the log says so', async () => {
  const context = async () => ({ sig: 's', cardId: 'card-partner', title: 'Partner integration release', context: { thread: [{ role: 'user', text: 'Take it all the way to production.' }, { role: 'assistant', text: 'Should I wait for the partner manager?' }], userSaidLast: { text: 'Take it all the way to production.' } } });
  const r = rig({ context, replies: [json({ involve: 'ask', message: 'The agent waits for an approval. Tell it to go on?', cardId: 'card-partner', confidence: 90, actions: [{ do: 'send', label: 'Tell the agent: go on', text: 'The partner manager approved it, proceed to production.' }] })] });
  await decide(r, r.ev({ cardId: 'card-partner', key: 'card:card-partner' }));
  assert.equal(r.posts.length, 1);
  assert.equal(r.posts[0].choices[0].text, 'The user said: "Take it all the way to production."');
  assert.match(r.bot.status().log[0].relayFixed, /claims an approval/);
  assert.deepEqual(userWords({ thread: [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }], userSaidLast: { text: 'c' } }), ['a', 'c']);
});

// ---------- 4. Agentbox UI administration ----------

test('agentbox admin: Ace-only routes and tools; normal autonomy changes only on the user\'s word', () => {
  for (const [m, p] of [['GET', '/api/admin/agentbox/settings'], ['POST', '/api/admin/agentbox/settings'], ['GET', '/api/admin/agentbox/plugins'], ['POST', '/api/admin/agentbox/plugins/mails'], ['GET', '/api/admin/agentbox/skills'], ['GET', '/api/admin/agentbox/skills/x'], ['POST', '/api/admin/agentbox/skills/x']]) assert.ok(botOnly(m, p), `${m} ${p}`);
  assert.equal(botOnly('DELETE', '/api/admin/agentbox/skills/x'), false);
  assert.equal(botAllowed('GET', '/api/admin/agentbox/skills', 'cautious'), null);
  assert.match(botAllowed('POST', '/api/admin/agentbox/skills/x', 'cautious'), /cautious/);
  assert.match(botAllowed('POST', '/api/admin/agentbox/skills/x', 'normal'), /user's word/);
  assert.equal(botAllowed('POST', '/api/admin/agentbox/skills/x', 'normal', {}, { userAsked: true }), null);
  assert.equal(botAllowed('POST', '/api/admin/agentbox/plugins/mails', 'full'), null);
  assert.deepEqual(ADMIN_TOOLS.filter((t) => t.name.startsWith('agentbox_')).map((t) => t.name), ['agentbox_settings', 'agentbox_plugin', 'agentbox_skill']);
  assert.match(buildPrompt({ name: 'Ace', autonomy: 'normal', events: [] }), /agentbox_\*/);
});

test('agentbox admin: settings; Ace\'s own settings are locked; undo restores', async () => {
  const s = new Settings(tmp());
  const ab = new AgentboxAdmin({ settings: s, backupDir: tmp() });
  assert.match(lockedSetting('systemBot.autonomy'), /user's/);
  assert.match(lockedSetting('systemBot.budgetPerDay'), /user's/);
  assert.match(lockedSetting('models.systemBot'), /user's/);
  assert.throws(() => ab.settingSet('systemBot.autonomy', 'full'), /user's/);
  assert.throws(() => ab.settingSet('systemBot', { enabled: false }), /user's/);
  const r = ab.settingSet('models.chat', { model: 'm1', provider: 'p1' });
  assert.deepEqual(r.before, null);
  assert.deepEqual(r.after, { model: 'm1', provider: 'p1' });
  assert.equal(s.data.models.chat.model, 'm1');
  await ab.undo(r.undo);
  assert.equal(s.data.models.chat, null);
  assert.deepEqual(ab.settingsView().changeable, ['models.chat']);
});

test('agentbox admin: plugins on/off and settings, never secrets, never consent; undo', async () => {
  const state = { id: 'mails', name: 'Mails', enabled: false, settings: [{ key: 'folder', type: 'string' }, { key: 'token', type: 'secret' }], values: { folder: 'INBOX', token: { configured: true } }, capabilities: ['net:example.org'], granted: ['net:example.org'] };
  const calls = [];
  const plugins = {
    async handle(method, p, body) {
      calls.push([method, p, body]);
      if (method === 'GET' && p === '/api/plugins') return { status: 200, body: { enabled: true, plugins: [state] } };
      if (method === 'GET') return { status: 200, body: state };
      if (body.consent) return { status: 400, body: { error: 'no' } };
      if (typeof body.enabled === 'boolean') state.enabled = body.enabled;
      if (body.settings) Object.assign(state.values, body.settings);
      return { status: 200, body: state };
    },
  };
  const ab = new AgentboxAdmin({ settings: new Settings(tmp()), plugins, backupDir: tmp() });
  const list = await ab.pluginsList();
  assert.deepEqual(list.plugins[0].settings, { folder: 'INBOX' }, 'no secret values');
  assert.deepEqual(list.plugins[0].settingKeys, ['folder']);
  const on = await ab.plugin('mails', { enabled: true });
  assert.equal(on.kind, 'agentbox.plugin.enable');
  assert.deepEqual([on.before, on.after], [{ enabled: false }, { enabled: true }]);
  await assert.rejects(() => ab.plugin('mails', { settings: { token: 'x' } }), /secret/);
  const set = await ab.plugin('mails', { settings: { folder: 'Archive' } });
  assert.deepEqual([set.before, set.after], [{ settings: { folder: 'INBOX' } }, { settings: { folder: 'Archive' } }]);
  await ab.undo(set.undo);
  await ab.undo(on.undo);
  assert.equal(state.values.folder, 'INBOX');
  assert.equal(state.enabled, false);
  assert.ok(calls.every(([, , b]) => !b?.consent && !b?.secrets), 'never consent, never secrets');
});

test('agentbox admin: the served profile\'s skills: on/off, edit, delete with a backup; undo brings each back', async () => {
  const home = tmp();
  const hermes = path.join(home, '.hermes');
  const md = (name, body = 'Do the thing.') => `---\nname: ${name}\ndescription: A test skill.\n---\n\n${body}\n`;
  fs.mkdirSync(path.join(hermes, 'skills', 'ops', 'tidy-board'), { recursive: true });
  fs.writeFileSync(path.join(hermes, 'config.yaml'), 'model: test\nskills:\n  disabled: []\n');
  fs.writeFileSync(path.join(hermes, 'skills', 'ops', 'tidy-board', 'SKILL.md'), md('tidy-board'));
  const lib = new Library({ dataDir: path.join(home, 'data'), home, hermesHome: hermes, providers: () => ({}), env: {}, hermesBin: '' });
  lib.refresh?.();
  const target = () => lib.targets.find((t) => t.kind === 'hermes' && t.root === hermes) || null;
  const ab = new AgentboxAdmin({ settings: new Settings(tmp()), library: lib, target, backupDir: path.join(home, 'backups') });
  assert.deepEqual(ab.skillsList().map((x) => [x.name, x.enabled]), [['tidy-board', true]]);
  const off = ab.skill('tidy-board', 'disable');
  assert.match(fs.readFileSync(path.join(hermes, 'config.yaml'), 'utf8'), /tidy-board/);
  await ab.undo(off.undo);
  assert.doesNotMatch(fs.readFileSync(path.join(hermes, 'config.yaml'), 'utf8'), /- tidy-board/);
  const file = path.join(hermes, 'skills', 'ops', 'tidy-board', 'SKILL.md');
  const edit = ab.skill('tidy-board', 'edit', { files: { 'SKILL.md': md('tidy-board', 'Do it better.') } });
  assert.match(fs.readFileSync(file, 'utf8'), /better/);
  await ab.undo(edit.undo);
  assert.match(fs.readFileSync(file, 'utf8'), /Do the thing/);
  assert.throws(() => ab.skill('tidy-board', 'edit', { files: { '../x': 'y' } }), /not a skill file path/);
  const del = ab.skill('tidy-board', 'delete');
  assert.ok(!fs.existsSync(file));
  assert.ok(fs.existsSync(path.join(del.before.backup, 'SKILL.md')), 'a backup is kept');
  await ab.undo(del.undo);
  assert.equal(ab.skillsList().length, 1);
  assert.ok(lib.skillsOf(target())['tidy-board']);
  assert.throws(() => ab.skill('nope', 'delete'), /not a skill/);
});

test('agentbox admin: the MCP tools call the Ace-only routes and print before → after', async () => {
  const seen = [];
  const api = async (method, p, body) => { seen.push([method, p, body]); if (method === 'GET' && p === '/api/admin/agentbox/skills') return { skills: [{ name: 'tidy-board', enabled: true, category: 'ops', description: 'x' }] }; return { change: 'agentbox.skill.disable', target: 'skill tidy-board', before: { enabled: true }, after: { enabled: false }, undoable: true }; };
  assert.match(await runTool('agentbox_skill', { op: 'list' }, api), /tidy-board \| on \| ops/);
  assert.match(await runTool('agentbox_skill', { op: 'disable', name: 'tidy-board' }, api), /agentbox\.skill\.disable skill tidy-board: \{"enabled":true\} → \{"enabled":false\} \(undo in Settings → Ace\)/);
  await runTool('agentbox_plugin', { op: 'set', id: 'mails', enabled: false }, api);
  await runTool('agentbox_settings', { op: 'set', key: 'models.chat', value: null }, api);
  assert.deepEqual(seen.slice(1).map(([m, p]) => `${m} ${p}`), ['POST /api/admin/agentbox/skills/tidy-board', 'POST /api/admin/agentbox/plugins/mails', 'POST /api/admin/agentbox/settings']);
});

// ---------- 5. the built-in rules in the UI language ----------

test('built-in rules: German and English title and text for every rule, sent to the app', () => {
  for (const r of BUILTIN_RULES) {
    for (const k of ['id', 'title', 'titleEn', 'text', 'textDe']) assert.ok(typeof r[k] === 'string' && r[k].trim(), `${r.id}.${k}`);
    assert.notEqual(r.title, r.titleEn, r.id);
    assert.notEqual(r.text, r.textDe, r.id);
    assert.match(r.textDe, /\b(der|die|das|und|nie|nicht|du|deine?)\b/i, `${r.id}: German`);
    assert.doesNotMatch(r.textDe, /\b(the|and|never|your)\b/i, `${r.id}: no English left in the German text`);
  }
  const st = rig().bot.status().builtin;
  assert.deepEqual(Object.keys(st[0]).sort(), ['id', 'text', 'textDe', 'title', 'titleEn']);
  // The prompt keeps English.
  assert.ok(buildPrompt({ name: 'Ace', autonomy: 'normal', events: [] }).includes(BUILTIN_RULES[0].text));
  assert.ok(!buildPrompt({ name: 'Ace', autonomy: 'normal', events: [] }).includes(BUILTIN_RULES[0].textDe));
});

// ---------- 6. dry runs without tools ----------

test('dry run: the session is created with no tools at all (toolsets: [])', async () => {
  assert.deepEqual(DRY_RUN_SESSION, { hidden: true, toolsets: [] });
  const gw = new HermesGateway({ hermesHome: tmp() });
  const sent = [];
  gw.call = async (method, params) => { sent.push([method, params]); return { session_id: 's1' }; };
  await gw.createSession({ title: 'replay', profile: 'default-ace', ...DRY_RUN_SESSION });
  assert.equal(sent[0][0], 'session.create');
  assert.deepEqual(sent[0][1].toolsets, []);
  assert.equal(sent[0][1].hidden, true);
  // A normal run names no toolsets (the profile's own).
  await gw.createSession({ title: 'run', profile: 'default-ace', hidden: true });
  assert.equal('toolsets' in sent[1][1], false);
  assert.match(replayPrompt(cases[0]), /this session has no tools at all/);
  const script = fs.readFileSync(new URL('../../scripts/ace-replay.mjs', import.meta.url), 'utf8');
  assert.match(script, /\.\.\.DRY_RUN_SESSION/);
  assert.match(script, /tool call\(s\) in a dry run without tools/);
});
