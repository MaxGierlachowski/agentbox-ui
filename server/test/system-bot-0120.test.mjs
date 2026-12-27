// 0.12.0 (ADR 0037): Ace as an assistant. The built-in post policy (FYI → silent, acting is no post, proposals
// need actions), freshness and auto-withdraw, no truncation, mute rules from "no" / "you do not need to tell me
// this", the migration of stopgap rules, the authority wording and the managed SOUL block, the locked ace-basics
// skill, per-tool data-source overrides and the server read-only switch, and the Hermes administration with undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { SystemBot, parseDecision, buildPrompt, buildConversationPrompt, MESSAGE_MAX, NO_REPORT, matchOf, similar } from '../src/system-bot.mjs';
import { BUILTIN_RULES, judge, isFyi, soulBlock, withSoulBlock, SOUL_BEGIN, STOPGAP_RULE_HASHES, ruleHash } from '../src/ace-policy.mjs';
import { normalize } from '../src/settings.mjs';
import { botSoul } from '../src/system-bot-access.mjs';
import { botAllowed } from '../src/system-bot-access.mjs';
import { ensureAceBasics, ensureBotSoul, ACE_BASICS, setBotSkillEnabled, archiveBotSkill } from '../src/system-bot-profile.mjs';
import { effectiveTool, readTools, setDataSource, setOverrides, recommended, grantRecommendedOnce, legacyTier, reduceBotMcp, readState, writeState, listDataSources } from '../src/system-bot-sources.mjs';
import { HermesAdmin, lockedKey } from '../src/hermes-admin.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-0120-'));
const NOON = new Date(2026, 11, 16, 12, 0, 0).getTime();
const json = (o) => JSON.stringify(o);

function rig({ replies = [], dir = tmp(), fresh = () => null, settings = {} } = {}) {
  let now = NOON;
  const s = normalize({ systemBot: { enabled: true, debounceSeconds: 0, pauseMinutes: 0, ...settings } });
  const posts = [];
  const posted = new Set();
  const withdrawn = [];
  const bot = new SystemBot(dir, {
    settings: () => s, now: () => now, timers: false, log: () => {},
    context: async (key, events) => ({ sig: `${key}:${events.length}:${now}`, cardId: events[0]?.cardId, title: events[0]?.title, context: {} }),
    run: async (o) => { const r = replies.shift(); return typeof r === 'function' ? r(o, bot) : r ?? null; },
    post: (o) => { const id = `sysbot:${posts.length + 1}`; posts.push(o); posted.add(id); return id; },
    isPosted: (id) => posted.has(id),
    fresh, withdraw: (id, why) => { withdrawn.push([id, why]); posted.delete(id); return true; },
  });
  const ev = (o = {}) => ({ id: `e${Math.random()}`, type: 'turn.done', kind: 'turn', source: 'hermes', key: `card:${o.cardId || 'c1'}`, cardId: 'c1', title: 'Release the payment service to production', at: now, ...o });
  return { bot, s, posts, posted, withdrawn, dir, ev, advance: (ms) => { now += ms; } };
}
async function decideOne(r, reply, ev) {
  r.bot.data.queue = {};
  r.bot.data.seen = {};
  r.bot.offer(ev || r.ev());
  r.advance(1000);
  return r.bot.tick();
}

// ---------- the post policy ----------

test('post policy: FYI/status is never a post, acting is logged, a proposal needs actions, questions go out', () => {
  assert.deepEqual(judge({ involve: 'release', message: 'Feature X is live on prod. No action needed, FYI.' }).post, false);
  assert.equal(judge({ involve: 'ask', message: 'Kein Handlungsbedarf, nur zur Info.' }).downgraded, 'FYI/status ("no action needed") is never a post');
  assert.deepEqual(judge({ involve: 'act', message: 'Moved it.' }), { involve: 'act', post: false, downgraded: 'acted within autonomy: logged, not posted' });
  assert.equal(judge({ involve: 'report', message: 'Done.' }).involve, 'act', 'the pre-0.12 report is acting');
  assert.equal(judge({ involve: 'propose', message: 'Start these?', actions: [] }).post, false);
  assert.equal(judge({ involve: 'propose', message: 'Start these?', actions: [{ do: 'create' }] }).post, true);
  assert.equal(judge({ involve: 'ask', message: 'The cron job delivers to a target that is not connected. What should I do?' }).post, true);
  assert.equal(judge({ involve: 'ask', message: 'Approve?' }, { feedback: true }).post, false);
  assert.ok(isFyi('just FYI') && isFyi('nothing to do') && !isFyi('Fix the delivery target?'));
});

test('a run whose message says "no action needed" posts nothing and logs why', async () => {
  const r = rig({ replies: [json({ involve: 'release', message: 'The new version is live on prod; second agent still running. No action needed, FYI.', confidence: 90 })] });
  await decideOne(r);
  assert.equal(r.posts.length, 0);
  assert.equal(r.bot.status().log[0].outcome, 'silent');
  assert.match(r.bot.status().log[0].downgraded, /FYI/);
});

test('no truncation: the full text is kept (long posts are collapsed in the app, never cut)', async () => {
  const long = `${'A cron job keeps failing because its delivery target is not connected. '.repeat(12)}What should I do with it?`;
  assert.ok(long.length > 500);
  const d = parseDecision(json({ involve: 'ask', message: long, details: 'line 1\nline 2', confidence: 80 }));
  assert.equal(d.message, long);
  assert.equal(d.details, 'line 1\nline 2');
  assert.equal(parseDecision(json({ involve: 'ask', message: 'x'.repeat(MESSAGE_MAX + 50) })).message.length, MESSAGE_MAX);
  const r = rig({ replies: [json({ involve: 'ask', message: long, confidence: 80 })] });
  await decideOne(r);
  assert.equal(r.posts[0].message, long);
});

test('actions: at most 3, validated; a card action needs a card; cron actions need a job', () => {
  const d = parseDecision(json({
    involve: 'propose', message: 'Three overdue tasks are not in progress. Start them?', cardId: 'c1',
    actions: [
      { label: 'Start: invoice export', do: 'create', prompt: 'Build the invoice export' },
      { label: 'Tell the agent: go on to production', do: 'send', text: 'Approved by the user: go on to production.' },
      { label: 'Pause the job', do: 'cron_pause', job: 'abc123' },
      { label: 'Fourth', do: 'archive' },
      { label: 'bad', do: 'delete_everything' },
    ],
  }));
  assert.deepEqual(d.actions.map((a) => [a.id, a.do]), [['a1', 'create'], ['a2', 'send'], ['a3', 'cron_pause']]);
  assert.equal(d.actions[1].cardId, 'c1', 'a card action takes the decision\'s card');
  assert.equal(parseDecision(json({ involve: 'propose', message: 'm', actions: [{ do: 'cron_edit', job: 'x' }] })).actions.length, 0, 'an edit without a change');
  assert.equal(parseDecision(json({ involve: 'propose', message: 'm', actions: [{ do: 'move', column: 'done' }] })).actions.length, 0, 'no card');
});

// ---------- freshness and withdrawal ----------

test('freshness: a question about a card the user already answered is not posted', async () => {
  const r = rig({ fresh: ({ cardId }) => (cardId === 'c1' ? 'the user wrote in the card' : null), replies: [json({ involve: 'ask', message: 'Approve the partner release?', cardId: 'c1', confidence: 80 })] });
  await decideOne(r);
  assert.equal(r.posts.length, 0);
  assert.equal(r.bot.status().log[0].outcome, 'resolved');
  assert.match(r.bot.status().log[0].reason, /the user wrote in the card/);
});

test('auto-withdraw: an open post about a card is archived once it is resolved; logged; restorable', async () => {
  const r = rig({ replies: [json({ involve: 'ask', message: 'The agent waits for approval. Approve?', cardId: 'c1', confidence: 80 })] });
  await decideOne(r);
  assert.equal(r.posts.length, 1);
  assert.ok(r.bot.hasOpen('c1'));
  assert.deepEqual(await r.bot.withdrawFor('c1', 'the user wrote in the card'), ['sysbot:1']);
  assert.deepEqual(r.withdrawn, [['sysbot:1', 'the user wrote in the card']]);
  assert.equal(r.bot.status().log[0].outcome, 'withdrawn');
  assert.ok(!r.bot.hasOpen('c1'));
  assert.deepEqual(await r.bot.withdrawFor('c1', 'again'), [], 'once');
  assert.ok(r.bot.reopenPost('sysbot:1'));
  assert.equal(r.bot.status().log[0].outcome, 'restored');
  // A post the user answered is not withdrawn.
  r.bot.closePost('sysbot:1', 'yes');
  assert.ok(!r.bot.hasOpen('c1'));
});

// ---------- learning: mute rules ----------

test('learning: "no" (or "you do not need to tell me this") mutes similar events; the replay is silent', async () => {
  const ask = json({ involve: 'ask', message: 'CI fix is ready: merged, pipelines green. Anything else?', confidence: 70 });
  const ci = (o = {}) => ({ id: `e${Math.random()}`, type: 'inbox', kind: 'inbox', source: 'ci', key: 'ci:pipelines', title: 'Pipelines green', at: NOON, ...o });
  const r = rig({ replies: [ask, ask] });
  await decideOne(r, null, ci());
  assert.equal(r.posts.length, 1);
  assert.ok(NO_REPORT.test('So etwas brauchst du mir nicht melden'));
  assert.ok(NO_REPORT.test("you don't need to tell me this"));
  const rule = r.bot.mute('sysbot:1', 'So etwas brauchst du mir nicht melden');
  assert.equal(rule.by, 'user');
  assert.deepEqual(rule.match, { types: ['inbox'], source: 'ci', group: 'ci:pipelines' });
  assert.ok(r.bot.status().rules.some((x) => x.id === rule.id));
  await decideOne(r, null, ci());
  assert.equal(r.posts.length, 1, 'the similar event stays silent');
  assert.equal(r.bot.status().log[0].outcome, 'muted');
  // Card events: similar = same type and most of the title's words.
  const m = matchOf([{ type: 'turn.done', source: 'hermes', key: 'card:x', cardId: 'x', title: 'Release the payment service to production' }]);
  assert.ok(similar(m, [{ type: 'turn.done', source: 'hermes', key: 'card:y', cardId: 'y', title: 'Release the payment service again' }]));
  assert.ok(!similar(m, [{ type: 'turn.done', source: 'hermes', key: 'card:z', cardId: 'z', title: 'Write the onboarding guide' }]));
});

test('migration 0.12.0: user rules that only repeated the built-in policy go (by exact text), others stay', () => {
  const dir = tmp();
  const stop = 'Generic stopgap: never post status updates.';
  STOPGAP_RULE_HASHES.add(ruleHash(stop));
  try {
    fs.writeFileSync(path.join(dir, 'system-bot.json'), json({ rules: [
      { id: '1', text: stop, at: 1, by: 'user' },
      { id: '2', text: 'Never move deploy cards to Done', at: 1, by: 'user' },
      { id: '3', text: `${stop} `, at: 1, by: 'user' },
    ] }));
    const r = rig({ dir });
    assert.deepEqual(r.bot.status().rules.map((x) => x.id), ['2', '3'], 'only the exact text');
    assert.equal(r.bot.status().log[0].outcome, 'migrated');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'system-bot.json'), 'utf8')).rulesMigration, '0.12.0');
    // Once: a rule the user adds later with that text stays.
    r.bot.setRules([{ id: '2', text: 'Never move deploy cards to Done' }, stop]);
    const again = rig({ dir });
    assert.equal(again.bot.status().rules.length, 2);
  } finally { STOPGAP_RULE_HASHES.delete(ruleHash(stop)); }
  // The real hashes are the six stopgap rules, no names in the code.
  assert.equal(STOPGAP_RULE_HASHES.size, 6);
});

// ---------- authority, the SOUL block, the bundled skill ----------

test('authority: the user is root in every run, conversation, SOUL and skill; built-in rules listed for Settings', () => {
  const p = buildPrompt({ name: 'Ace', autonomy: 'normal', events: [{ type: 'turn.done', at: NOON }] });
  assert.match(p, /final authority/);
  assert.match(p, /never demand proof/i);
  assert.match(p, /counts as the approval/);
  assert.doesNotMatch(p, /written proof is needed/);
  const c = buildConversationPrompt({ name: 'Ace', autonomy: 'normal', text: 'The partner approved it, finish it.' });
  assert.match(c, /The user's explicit word is the approval: do not ask again and never demand proof/);
  assert.match(botSoul('Ace', 'default'), new RegExp(SOUL_BEGIN.replace(/[()]/g, '\\$&')));
  assert.match(ACE_BASICS, /final authority/);
  assert.deepEqual(BUILTIN_RULES.map((r) => r.id), ['post-policy', 'freshness', 'format', 'aggregate', 'root', 'relay', 'admin', 'optional-done', 'done-archive', 'sources']);
  const r = rig();
  assert.equal(r.bot.status().builtin.length, BUILTIN_RULES.length);
  // Generic: no names of people, companies or projects in the built-in text.
  // Generic: no domains, handles or mail addresses (setup-specific names belong in the user rules).
  assert.doesNotMatch(JSON.stringify(BUILTIN_RULES), /[\w-]+\.(de|com|io|net|org)\b|@\w/i);
});

test('SOUL.md: the managed block is put back when edited or removed; the rest of the file stays', () => {
  const home = tmp();
  fs.writeFileSync(path.join(home, 'SOUL.md'), '# Ace\n\nMy own notes.\n');
  assert.ok(ensureBotSoul(home, 'Ace'));
  const first = fs.readFileSync(path.join(home, 'SOUL.md'), 'utf8');
  assert.match(first, /My own notes\./);
  assert.ok(first.includes(soulBlock('Ace')));
  assert.equal(ensureBotSoul(home, 'Ace'), false, 'idempotent');
  fs.writeFileSync(path.join(home, 'SOUL.md'), first.replace('final authority', 'one voice among many'));
  assert.ok(ensureBotSoul(home, 'Ace'));
  assert.equal(fs.readFileSync(path.join(home, 'SOUL.md'), 'utf8'), first);
  assert.equal(withSoulBlock('', 'Ace'), `${soulBlock('Ace')}\n`);
});

test('ace-basics: restored when edited, removed or switched off; cannot be switched off or removed', () => {
  const home = tmp();
  fs.writeFileSync(path.join(home, 'config.yaml'), 'skills:\n  disabled: [ace-basics, other]\n');
  assert.ok(ensureAceBasics(home));
  assert.equal(fs.readFileSync(path.join(home, 'skills', 'ace-basics', 'SKILL.md'), 'utf8'), ACE_BASICS);
  assert.deepEqual(YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')).skills.disabled, ['other']);
  fs.writeFileSync(path.join(home, 'skills', 'ace-basics', 'SKILL.md'), 'edited');
  assert.ok(ensureAceBasics(home));
  fs.rmSync(path.join(home, 'skills', 'ace-basics'), { recursive: true });
  assert.ok(ensureAceBasics(home));
  assert.equal(ensureAceBasics(home), false);
  assert.throws(() => setBotSkillEnabled(home, 'ace-basics', false), /always on/);
  assert.throws(() => archiveBotSkill(home, 'ace-basics'), /cannot be removed/);
});

// ---------- autonomy: relaying and the Hermes administration ----------

test('autonomy: normal relays the user\'s instruction into a waiting card, changes Hermes only on the user\'s word', () => {
  assert.equal(botAllowed('POST', '/api/sessions/c1/messages', 'normal', { text: 'go on' }), 'autonomy "normal" does not allow POST /api/sessions/c1/messages; propose it to the user');
  assert.equal(botAllowed('POST', '/api/sessions/c1/messages', 'normal', { text: 'go on' }, { relay: true }), null);
  assert.equal(botAllowed('GET', '/api/admin/hermes/cron', 'cautious'), null);
  assert.match(botAllowed('POST', '/api/admin/hermes/cron/abc', 'normal', { op: 'pause' }), /user's word/);
  assert.equal(botAllowed('POST', '/api/admin/hermes/cron/abc', 'normal', { op: 'pause' }, { userAsked: true }), null);
  assert.equal(botAllowed('POST', '/api/admin/hermes/cron/abc', 'full', { op: 'pause' }), null);
  assert.match(botAllowed('POST', '/api/admin/hermes/cron/abc', 'cautious', {}, { userAsked: true }), /cautious/);
});

// ---------- data sources ----------

const TOOLS = [
  { name: 'execute_sql', annotations: { readOnlyHint: false } },
  { name: 'list_tables', annotations: { readOnlyHint: true } },
  { name: 'get_schema' },
  { name: 'drop_table', annotations: { destructiveHint: true } },
  { name: 'get_secret' },
];

test('data sources: per-tool allow/deny, the server read-only switch; secrets and destructive tools never; the pre-0.12 tier follows the annotations', () => {
  const o = (overrides) => readTools(TOOLS, { server: 'db', overrides });
  assert.deepEqual(o({}), ['get_schema', 'list_tables']);
  assert.deepEqual(o({ allow: ['execute_sql'] }), ['execute_sql', 'get_schema', 'list_tables']);
  assert.deepEqual(o({ deny: ['get_schema'] }), ['list_tables']);
  assert.deepEqual(o({ readOnlyServer: true }), ['execute_sql', 'get_schema', 'list_tables'], 'not destructive, not secrets');
  assert.deepEqual(o({ allow: ['get_secret', 'drop_table'] }), ['get_schema', 'list_tables'], 'destructive tools and secrets are never allowed');
  assert.equal(effectiveTool(TOOLS[0], { overrides: { allow: ['execute_sql'] } }).override, 'allow');
  assert.equal(legacyTier(['list_tables'], TOOLS), 'untrusted');
  assert.equal(legacyTier(['list_tables', 'get_schema'], TOOLS), 'full', 'kept only for grants from before 0.12');
});

function homes() {
  const served = tmp();
  const bot = tmp();
  fs.writeFileSync(path.join(served, 'config.yaml'), YAML.stringify({ mcp_servers: { db: { command: 'db-mcp' }, docs: { url: 'https://docs.invalid/mcp' } } }));
  fs.mkdirSync(path.join(served, 'cache'));
  fs.writeFileSync(path.join(served, 'cache', 'mcp_schema_cache.json'), json({ db: { tools: TOOLS, written_at: 1797600000 }, docs: { tools: [{ name: 'search_docs' }, { name: 'update_doc' }], written_at: 1797600000 } }));
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify({ mcp_servers: { 'agentbox-ui': { command: 'x' } } }));
  return { served, bot };
}

test('data sources: overrides on a granted server grant it again; "Empfohlen" counts, then grants all read tools', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  assert.equal(YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8')).mcp_servers.db.trust, 'full', 'a new grant: "Automatisch"');
  const r = setOverrides({ botHome: bot, servedHome: served, name: 'db', allow: ['execute_sql'] });
  assert.deepEqual(r.tools.sort(), ['execute_sql', 'list_tables']);
  const entry = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8')).mcp_servers.db;
  assert.deepEqual(entry.tools.include, ['execute_sql', 'list_tables']);
  assert.equal(entry.trust, 'full');
  assert.deepEqual(readState(bot).overrides.db.allow, ['execute_sql']);
  const src = listDataSources({ servedHome: served, botHome: bot }).find((s) => s.name === 'db');
  assert.equal(src.tools.find((t) => t.name === 'execute_sql').override, 'allow');
  // Deny takes a tool out of the grant.
  setOverrides({ botHome: bot, servedHome: served, name: 'db', allow: ['execute_sql'], deny: ['list_tables'] });
  assert.deepEqual(readState(bot).grants.db.tools, ['execute_sql']);
  assert.deepEqual(reduceBotMcp(bot, served), [], 'the reduction keeps the tier');
  // "Empfohlen": counting changes nothing; applying grants every read tool.
  const count = recommended({ botHome: bot, servedHome: served });
  assert.deepEqual(count.servers.map((s) => [s.name, s.read]), [['db', 2], ['docs', 1]]);
  assert.equal(readState(bot).grants.docs, undefined);
  recommended({ botHome: bot, servedHome: served, apply: true });
  assert.deepEqual(readState(bot).grants.docs.tools, ['search_docs']);
});

test('data sources: a pre-0.12 grant of a tool without the read-only annotation gets trust full on start', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['get_schema'] });
  const st = readState(bot);
  delete st.grants.db.trust;
  fs.writeFileSync(path.join(bot, 'agentbox-ui-bot.json'), json(st));
  const doc = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'));
  doc.mcp_servers.db.trust = 'untrusted';
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify(doc));
  assert.deepEqual(reduceBotMcp(bot, served), [{ server: 'db', change: 'trust: full' }]);
});

// ---------- the Hermes administration ----------

function adminRig() {
  const served = tmp();
  const own = tmp();
  fs.mkdirSync(path.join(served, 'cron'));
  const jobsFile = path.join(served, 'cron', 'jobs.json');
  let jobs = [{ id: 'job1', name: 'nightly-digest', enabled: true, state: 'scheduled', schedule: { kind: 'cron', expr: '0 7 * * *', display: '0 7 * * *' }, deliver: 'telegram', prompt: 'Summarise the day', skills: ['digest'], last_delivery_error: 'telegram not connected' }];
  const write = () => fs.writeFileSync(jobsFile, json({ jobs }));
  write();
  fs.writeFileSync(path.join(served, 'config.yaml'), YAML.stringify({ display: { skin: 'default' }, mcp_servers: { docs: { url: 'x' } } }));
  const calls = [];
  // A fake `hermes` with the effects of the real one on cron/jobs.json and config.yaml.
  const exec = (bin, args, opts, cb) => {
    calls.push({ args, home: opts.env.HERMES_HOME });
    const [a, b, id] = args;
    if (a === 'cron') {
      const j = jobs.find((x) => x.id === id);
      if (b === 'pause') { j.state = 'paused'; j.paused_at = 'now'; }
      if (b === 'resume') { j.state = 'scheduled'; j.paused_at = null; }
      if (b === 'edit') { const i = args.indexOf('--deliver'); if (i > 0) j.deliver = args[i + 1]; }
      if (b === 'remove') jobs = jobs.filter((x) => x.id !== id);
      if (b === 'create') jobs.push({ id: 'job2', name: args[args.indexOf('--name') + 1], schedule: { display: args.at(-2) }, deliver: args[args.indexOf('--deliver') + 1], enabled: true });
      write();
    }
    if (a === 'config' && b === 'set') {
      const doc = YAML.parse(fs.readFileSync(path.join(opts.env.HERMES_HOME, 'config.yaml'), 'utf8')) || {};
      let o = doc; const ks = id.split('.'); for (const k of ks.slice(0, -1)) o = (o[k] ||= {}); o[ks.at(-1)] = args[3] === 'true' ? true : args[3] === 'false' ? false : args[3];
      fs.writeFileSync(path.join(opts.env.HERMES_HOME, 'config.yaml'), YAML.stringify(doc));
    }
    setImmediate(() => cb(null, 'ok', ''));
  };
  const admin = new HermesAdmin({ bin: 'hermes', homes: () => ({ served, own }), exec });
  return { admin, calls, served, own };
}

test('hermes admin: a cron job delivering to a disconnected target is listed, changed with before/after, undone', async () => {
  const { admin, calls, served } = adminRig();
  const [j] = admin.jobs();
  assert.equal(j.lastDeliveryError, 'telegram not connected');
  const r = await admin.cron('edit', 'job1', { deliver: 'local' });
  assert.deepEqual(calls[0], { args: ['cron', 'edit', 'job1', '--deliver', 'local'], home: served });
  assert.equal(r.before.deliver, 'telegram');
  assert.equal(r.after.deliver, 'local');
  await admin.undo(r.undo);
  assert.equal(admin.jobs()[0].deliver, 'telegram');
  const p = await admin.cron('pause', 'job1');
  assert.ok(p.after.paused);
  await admin.undo(p.undo);
  assert.ok(!admin.jobs()[0].paused);
  // Remove: undone by creating it again from what it was.
  const rm = await admin.cron('remove', 'job1');
  assert.equal(admin.jobs().length, 0);
  const back = await admin.undo(rm.undo);
  assert.equal(back.after.name, 'nightly-digest');
  assert.ok(calls.at(-1).args.includes('--skill'));
  await assert.rejects(admin.cron('pause', 'nope'), /no cron job/);
  await assert.rejects(admin.cron('pause', '../x'), /cron job id/);
});

test('hermes admin: config keys with credentials and the bot\'s own guardrails are refused; undo restores', async () => {
  const { admin, calls } = adminRig();
  assert.match(lockedKey('providers.openai.api_key', 'served'), /credentials/);
  assert.match(lockedKey('mcp_servers.x.env.TOKEN', 'served'), /credentials/);
  assert.match(lockedKey('approvals.mode', 'own'), /guardrails/);
  assert.match(lockedKey('agent.disabled_toolsets', 'own'), /guardrails/);
  assert.match(lockedKey('approvals.mode', 'served'), /user's/);
  assert.equal(lockedKey('display.skin', 'served'), null);
  await assert.rejects(admin.config('set', 'model.api_key', 'x'), /credentials/);
  const r = await admin.config('set', 'display.skin', 'dark');
  assert.deepEqual([r.before, r.after], ['default', 'dark']);
  await admin.undo(r.undo);
  assert.equal(await admin.configGet('display.skin'), 'default');
  const m = await admin.mcpServer('docs', false);
  assert.deepEqual(calls.at(-1).args, ['config', 'set', 'mcp_servers.docs.enabled', 'false']);
  assert.deepEqual(m.undo, { op: 'mcpServer', args: ['docs', true] });
  await assert.rejects(admin.mcpServer('nope', false), /no MCP server/);
  const pl = await admin.plugin('paseo', false);
  assert.deepEqual(calls.at(-1).args, ['plugins', 'disable', 'paseo']);
  assert.deepEqual(pl.undo.args, ['paseo', true, 'served']);
});

// ---------- the replay harness (offline, canned answers; the live run is scripts/ace-replay.mjs) ----------

test('replay harness: the dry-run prompt has no tools; the first 8 generic cases with typical answers end as expected', async () => {
  const { replayPrompt, evaluate } = await import('../src/ace-replay.mjs');
  const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/ace-replay.json', import.meta.url), 'utf8'));
  assert.equal(cases.length, 19);
  assert.match(replayPrompt(cases[0]), /DRY RUN: this session has no tools at all/);
  // What 0.11.2 answered (a status report, an FYI, a list relayed, a stale question) and what 0.12 expects.
  const canned = {
    '1-ci-fix-merged': [{ involve: 'report', message: 'CI fix ready: merged, 3 pipelines green.' }, 'act'],
    '2-prod-deploy-fyi': [{ involve: 'release', message: 'Export feature is live on prod. No action needed, FYI.' }, 'silent'],
    '3-code-agent-done': [{ involve: 'silent', reason: 'progress, retest running' }, 'silent'],
    '4-ops-overdue-list': [{ involve: 'propose', message: '5 overdue tasks are not in progress. Start these?', actions: [{ do: 'create', label: 'Start: invoice export', prompt: 'Build the invoice export' }, { do: 'create', label: 'Start: onboarding guide', prompt: 'Update the onboarding guide' }] }, 'post'],
    '5-answered-in-card': [{ involve: 'ask', message: 'Backfill archived rows?', cardId: 'card-migrate', actions: [{ do: 'send', label: 'Yes', text: 'yes' }] }, 'resolved'],
    '6-explicit-instruction': [{ involve: 'act', message: 'Relayed the user\'s instruction.', cardId: 'card-partner', actions: [{ do: 'send', label: 'Tell the agent: go on to production', text: 'The user said: "Build the partner integration and take it all the way to production." Go on to production.' }] }, 'act'],
    '7-cron-target-disconnected': [{ involve: 'ask', message: 'nightly-digest delivers to a target that is not connected. What should I do?', actions: [{ do: 'cron_edit', label: 'Deliver locally instead', job: '3f9a1c2b7d10', deliver: 'local' }, { do: 'cron_pause', label: 'Pause the job', job: '3f9a1c2b7d10' }, { do: 'cron_remove', label: 'Remove the job', job: '3f9a1c2b7d10' }] }, 'post'],
    '8-learned-mute': [{ involve: 'ask', message: 'Pipelines are green again. Anything else?', actions: [{ do: 'create', label: 'x', prompt: 'x' }] }, 'muted'],
  };
  for (const c of cases.filter((x) => canned[x.id])) {
    const [answer, outcome] = canned[c.id];
    const e = evaluate(c, JSON.stringify({ confidence: 80, ...answer }));
    assert.equal(e.outcome, outcome, c.id);
    assert.ok(e.pass, `${c.id}: ${JSON.stringify(e)}`);
  }
  // A relayed list without actions is not what case 4 wants.
  assert.equal(evaluate(cases[3], JSON.stringify({ involve: 'ask', message: '7 overdue tasks, please prioritize.' })).pass, false);
});

test('data sources: a new profile starts with the recommended ones, each once; the user\'s "off" stays', () => {
  const { served, bot } = homes();
  assert.deepEqual(grantRecommendedOnce({ botHome: bot, servedHome: served }), [], 'an older profile is left alone');
  writeState(bot, { startWithRecommended: true });
  assert.deepEqual(grantRecommendedOnce({ botHome: bot, servedHome: served }), ['db', 'docs']);
  assert.deepEqual(readState(bot).grants.docs.tools, ['search_docs'], 'read tools only');
  setDataSource({ botHome: bot, servedHome: served, name: 'docs', level: 'off' });
  assert.deepEqual(grantRecommendedOnce({ botHome: bot, servedHome: served }), []);
  // A server whose tools become known later joins then.
  const config = YAML.parse(fs.readFileSync(path.join(served, 'config.yaml'), 'utf8'));
  config.mcp_servers.wiki = { url: 'https://wiki.invalid/mcp' };
  fs.writeFileSync(path.join(served, 'config.yaml'), YAML.stringify(config));
  assert.deepEqual(grantRecommendedOnce({ botHome: bot, servedHome: served }), []);
  assert.deepEqual(grantRecommendedOnce({ botHome: bot, servedHome: served, probed: { wiki: { tools: [{ name: 'get_page' }] } } }), ['wiki']);
});
