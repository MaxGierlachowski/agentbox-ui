// Ace's own profile since 0.11.1 (ADR 0035): data sources read-only (tool classification, grants, the reduction
// on start that never switches anything on), a fresh memory and his own skills after a clone, the one-time
// migration of a 0.11.0 profile (also in the hand-made interim state: every MCP server but the board's off), and
// his model read from and written into his profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { classifyTool, readTools, declaresReadOnly, listDataSources, setDataSource, reduceBotMcp, grantedSources, readState, cachedTools } from '../src/system-bot-sources.mjs';
import { BOT_DISABLED_TOOLSETS, BACKUP_DIR, ACE_BASICS, MEMORY_DELIMITER, ensureBotConfig, listBotSkills, memoryEntries, needsReset, readBotModel, resetFromClone, resetLeftoverUser, writeBotModel } from '../src/system-bot-profile.mjs';
import { buildPrompt, sourcesText } from '../src/system-bot.mjs';
import { discoverTargets } from '../src/library/targets.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-0111-'));
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const yaml = (home) => YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8'));
const skill = (dir, name, body = 'Do it.') => write(path.join(dir, name, 'SKILL.md'), `---\nname: ${path.basename(name)}\ndescription: ${name}\n---\n\n${body}\n`);

const BOARD = { command: 'node', args: ['agentbox-ui.mjs', 'mcp'] };
const DB = { command: 'db-mcp', env: { DB_URL: 'db://x' } };
const MAIL = { url: 'https://mail.example/mcp', headers: { Authorization: 'Bearer abc' }, tools: { include: ['search_threads', 'get_thread', 'create_draft'] } };
const CRM = { command: 'crm-mcp' };

/** A served profile (config, memory, skills with usage, Hermes' schema cache) and a clone of it as Ace's. */
function world() {
  const root = tmp();
  const served = path.join(root, 'served');
  const bot = path.join(root, 'profiles', 'default-ace');
  const config = { model: { default: 'big-model', provider: 'anthropic', base_url: 'https://api.example', api_mode: 'messages' }, mcp_servers: { 'agentbox-ui': BOARD, db: DB, mail: MAIL, crm: CRM } };
  write(path.join(served, 'config.yaml'), YAML.stringify(config));
  write(path.join(served, 'memories', 'MEMORY.md'), ['User works on a payments app', 'Deploys happen on Fridays'].join(MEMORY_DELIMITER));
  write(path.join(served, 'memories', 'USER.md'), 'Name: Sam');
  skill(path.join(served, 'skills'), 'ops/deploy-check');
  skill(path.join(served, 'skills'), 'writing');
  skill(path.join(served, 'skills'), 'autonomous-ai-agents/hermes-agent');
  const usage = {
    'deploy-check': { created_by: 'agent', created_at: '2026-11-01T00:00:00Z', patch_count: 3, last_patched_at: '2026-11-02T00:00:00Z' },
    writing: { created_by: 'agent', created_at: '2026-11-03T00:00:00Z', patch_count: 0 },
  };
  write(path.join(served, 'skills', '.usage.json'), JSON.stringify(usage));
  write(path.join(served, 'cache', 'mcp_schema_cache.json'), JSON.stringify({
    db: { written_at: 1765000000, tools: [
      { name: 'list_tables', annotations: { readOnlyHint: true } },
      { name: 'execute_sql', annotations: { readOnlyHint: true } },
      { name: 'drop_table', annotations: { destructiveHint: true } },
      { name: 'insert_rows' },
    ] },
    mail: { tools: [{ name: 'search_threads' }, { name: 'get_thread' }, { name: 'create_draft' }, { name: 'list_labels' }] },
    crm: { tools: [{ name: 'find_records' }, { name: 'update_record' }, { name: 'run_workflow' }, { name: 'get_api_key', annotations: { readOnlyHint: true } }] },
  }));
  // The clone (what `profiles.create … clone_config` leaves): everything copied.
  fs.cpSync(served, bot, { recursive: true });
  write(path.join(bot, 'skills', '.curator_ledger.jsonl'), '{"op":"patch"}\n');
  return { root, served, bot };
}

// ---------- classification ----------

test('classifyTool: secrets and destructive never; annotations first; write names never; read-only servers; exec only annotated', () => {
  const c = (name, annotations, server) => classifyTool({ name, annotations }, { server });
  assert.equal(c('get_secret', { readOnlyHint: true }).reason, 'handles secrets');
  assert.equal(c('list_api_keys').read, false);
  assert.equal(c('wipe', { destructiveHint: true, readOnlyHint: true }).read, false);
  assert.equal(c('execute_sql', { readOnlyHint: true }).read, true);
  assert.equal(c('create_draft', { readOnlyHint: true }).read, true, 'the annotation wins over the name');
  assert.equal(c('create_draft').read, false);
  assert.equal(c('slack_send_message_draft').read, false);
  assert.equal(c('Payments-Production-Read__payments_api_write').read, false, 'a write name in a read-only scope');
  assert.equal(c('Db-Production-Read__execute_sql', { readOnlyHint: false }).reason, 'read-only server');
  assert.equal(c('Db-Staging-Read_Write__list_schemas', { readOnlyHint: false }).read, false);
  assert.equal(c('list_schemas', { readOnlyHint: false }).reason, 'server marks it as not read-only');
  assert.equal(c('execute_sql').read, false);
  assert.equal(c('Analytics__exec').read, false);
  assert.equal(c('query_sql').read, false, '*sql* is execution');
  for (const n of ['get_issue', 'list_cycles', 'search_threads', 'read_canvas', 'query_events', 'describe_db', 'payments_api_read', 'users_search', 'Plane__getIssue']) assert.equal(c(n).read, true, n);
  assert.equal(c('analyze_db_health').read, false, 'not recognisably read-only');
  assert.equal(c('list_tables', undefined, 'db-readonly').read, true);
  assert.equal(c('vacuum', undefined, 'db-readonly').reason, 'read-only server');
  assert.ok(declaresReadOnly('Db-Production-Read') && declaresReadOnly('crm_readonly') && !declaresReadOnly('Read_Write') && !declaresReadOnly('reader'));
  assert.deepEqual(readTools([{ name: 'b_get' }, { name: 'a_list' }, { name: 'delete_x' }]), ['a_list', 'b_get']);
});

// ---------- a new profile: fresh memory, own skills, no foreign MCP servers ----------

test('a fresh clone: empty memory, only hermes-agent + ace-basics, usage reset, no ledger, every MCP server but the board off, toolsets off', () => {
  const { served, bot } = world();
  const r = resetFromClone(bot, served, { fresh: true, now: Date.parse('2026-12-18T10:00:00Z') });
  assert.equal(r.memoryRemoved, 2);
  assert.deepEqual(memoryEntries(bot), []);
  assert.equal(fs.readFileSync(path.join(bot, 'memories', 'USER.md'), 'utf8'), '');
  assert.deepEqual(r.skillsKept, ['autonomous-ai-agents/hermes-agent']);
  assert.deepEqual(r.skillsMoved.sort(), ['ops/deploy-check', 'writing']);
  assert.ok(!fs.existsSync(path.join(bot, 'skills', 'ops')), 'an emptied category goes too');
  assert.ok(!fs.existsSync(path.join(bot, BACKUP_DIR)), 'no backup for a fresh profile');
  assert.equal(fs.readFileSync(path.join(bot, 'skills', 'ace-basics', 'SKILL.md'), 'utf8'), ACE_BASICS);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(bot, 'skills', '.usage.json'), 'utf8')), {});
  assert.ok(!fs.existsSync(path.join(bot, 'skills', '.curator_ledger.jsonl')));
  assert.ok(fs.existsSync(path.join(bot, '.no-bundled-skills')));
  assert.equal(needsReset(bot), false);

  const changes = reduceBotMcp(bot);
  assert.deepEqual(changes.map((c) => c.server).sort(), ['crm', 'db', 'mail']);
  const cfg = yaml(bot);
  assert.deepEqual(cfg.mcp_servers['agentbox-ui'], BOARD, 'the board tools stay');
  for (const n of ['db', 'mail', 'crm']) assert.equal(cfg.mcp_servers[n].enabled, false, n);
  assert.deepEqual(reduceBotMcp(bot), [], 'idempotent');

  const changed = ensureBotConfig(bot);
  const after = yaml(bot);
  assert.ok(changed.includes('approvals.mode'));
  assert.equal(after.approvals.mode, 'manual');
  assert.deepEqual(after.agent.disabled_toolsets, BOT_DISABLED_TOOLSETS);
  assert.deepEqual(ensureBotConfig(bot), []);

  const { skills, inherited } = listBotSkills(bot);
  assert.deepEqual(skills.map((s) => [s.name, s.origin]), [['ace-basics', 'bundled']]);
  assert.equal(inherited, 1, 'hermes-agent');
  assert.match(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'), /big-model/, 'model and credentials stay');
});

test('disabled toolsets are added to the ones already there, never removed', () => {
  const home = tmp();
  write(path.join(home, 'config.yaml'), 'agent:\n  disabled_toolsets: [mytool, terminal]\n');
  ensureBotConfig(home);
  const list = yaml(home).agent.disabled_toolsets;
  assert.deepEqual(list.slice(0, 2), ['mytool', 'terminal']);
  assert.equal(list.filter((t) => t === 'terminal').length, 1);
  for (const t of BOT_DISABLED_TOOLSETS) assert.ok(list.includes(t), t);
});

// ---------- data sources ----------

test('data sources: listed from the served profile with classified tools; a grant is read-only with the confirmed tools only', () => {
  const { served, bot } = world();
  resetFromClone(bot, served, { fresh: true });
  reduceBotMcp(bot);
  const list = listDataSources({ servedHome: served, botHome: bot });
  assert.deepEqual(list.map((s) => [s.name, s.level]), [['crm', 'off'], ['db', 'off'], ['mail', 'off']]);
  const db = list.find((s) => s.name === 'db');
  assert.deepEqual(db.tools.filter((t) => t.read).map((t) => t.name), ['list_tables', 'execute_sql']);
  assert.equal(db.tools.find((t) => t.name === 'drop_table').reason, 'destructive');
  assert.equal(db.toolsFrom, 'cache');
  assert.equal(list.find((s) => s.name === 'crm').tools.find((t) => t.name === 'get_api_key').read, false);

  assert.throws(() => setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables', 'insert_rows'] }), /not read tools: insert_rows/);
  assert.throws(() => setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'full', tools: ['list_tables'] }), /off or read/);
  assert.throws(() => setDataSource({ botHome: bot, servedHome: served, name: 'agentbox-ui', level: 'off' }), /always on/);
  assert.throws(() => setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: [] }), /no tools/);

  const r = setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables', 'execute_sql'], now: Date.parse('2026-12-18T10:00:00Z') });
  assert.deepEqual(r.tools, ['execute_sql', 'list_tables']);
  const entry = yaml(bot).mcp_servers.db;
  assert.deepEqual(entry, { ...DB, tools: { include: ['execute_sql', 'list_tables'] }, trust: 'untrusted' }, 'fresh copy of the served entry, no enabled: false');
  assert.deepEqual(readState(bot).grants.db, { tools: ['execute_sql', 'list_tables'], at: '2026-12-18T10:00:00.000Z', trust: 'untrusted', computed: 'untrusted' });
  assert.deepEqual(grantedSources(bot), [{ name: 'db', tools: ['execute_sql', 'list_tables'] }]);
  assert.equal(listDataSources({ servedHome: served, botHome: bot }).find((s) => s.name === 'db').level, 'read');
  assert.deepEqual(reduceBotMcp(bot), [], 'a grant survives the reduction');

  // The served profile's own filter still applies: mail only has search_threads, get_thread, create_draft.
  const m = setDataSource({ botHome: bot, servedHome: served, name: 'mail', level: 'read', tools: ['search_threads', 'list_labels'] });
  assert.deepEqual(m.tools, ['search_threads']);

  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'off' });
  assert.equal(yaml(bot).mcp_servers.db.enabled, false);
  assert.equal(readState(bot).grants.db, undefined);
});

test('data sources: tools unknown until listed; a probe result counts', () => {
  const { served, bot } = world();
  fs.rmSync(path.join(served, 'cache'), { recursive: true });
  resetFromClone(bot, served, { fresh: true });
  assert.equal(listDataSources({ servedHome: served, botHome: bot }).find((s) => s.name === 'crm').tools, null);
  assert.throws(() => setDataSource({ botHome: bot, servedHome: served, name: 'crm', level: 'read', tools: ['find_records'] }), /not known yet/);
  const known = { tools: [{ name: 'find_records' }, { name: 'update_record' }], at: '2026-12-18T10:00:00Z' };
  assert.equal(listDataSources({ servedHome: served, botHome: bot, probed: { crm: known } }).find((s) => s.name === 'crm').toolsFrom, 'probe');
  assert.deepEqual(setDataSource({ botHome: bot, servedHome: served, name: 'crm', level: 'read', tools: ['find_records'], known }).tools, ['find_records']);
  assert.deepEqual(cachedTools(served), {});
});

test('the reduction on start: ungranted servers off, include cut to the grant, trust untrusted, nothing switched on', () => {
  const { bot } = world();
  const cfg = yaml(bot);
  cfg.mcp_servers.db = { ...DB, tools: { include: ['list_tables', 'insert_rows'] } };
  cfg.mcp_servers.crm = { ...CRM, enabled: false };
  write(path.join(bot, 'config.yaml'), YAML.stringify(cfg));
  write(path.join(bot, 'agentbox-ui-bot.json'), JSON.stringify({ grants: { db: { tools: ['list_tables'] }, crm: { tools: ['find_records'] } } }));
  const changes = reduceBotMcp(bot);
  const after = yaml(bot).mcp_servers;
  assert.deepEqual(after.db.tools.include, ['list_tables']);
  assert.equal(after.db.trust, 'untrusted');
  assert.equal(after.mail.enabled, false, 'on without a grant: off');
  assert.equal(after.crm.enabled, false, 'off stays off, even with a grant');
  assert.deepEqual(changes.map((c) => c.server).sort(), ['db', 'db', 'mail']);
});

test('the prompt names the granted data sources (read-only) or says there are none', () => {
  const ev = [{ type: 'column', key: 'card:c1', title: 'Deploy', at: 0 }];
  assert.match(buildPrompt({ name: 'Ace', autonomy: 'normal', events: ev }), /Data sources: none granted/);
  const p = buildPrompt({ name: 'Ace', autonomy: 'normal', events: ev, sources: [{ name: 'db', tools: ['list_tables', 'execute_sql'] }] });
  assert.match(p, /Data sources \(granted by the user, read-only\)/);
  assert.match(p, /- db: list_tables, execute_sql/);
  assert.match(sourcesText([{ name: 'x', tools: Array.from({ length: 45 }, (_, i) => `t${i}`) }])[1], /… \(45 tools\)/);
});

// ---------- migration of a 0.11.0 profile ----------

test('migration of a profile in the interim state (every server but the board off by hand): backup, clone entries out, Ace\'s own kept, nothing re-enabled', () => {
  const { served, bot } = world();
  // The interim state on the user's machine: every MCP server but the board's switched off by hand.
  const cfg = yaml(bot);
  for (const n of ['db', 'mail', 'crm']) cfg.mcp_servers[n] = { ...cfg.mcp_servers[n], enabled: false };
  cfg.skills = { disabled: ['writing'] };
  write(path.join(bot, 'config.yaml'), YAML.stringify(cfg));
  // Ace's own: a memory entry, a skill he created, a patch of an inherited one.
  write(path.join(bot, 'memories', 'MEMORY.md'), ['User works on a payments app', 'Deploys happen on Fridays', 'Ace: the user wants deploy cards closed only by hand'].join(MEMORY_DELIMITER));
  skill(path.join(bot, 'skills'), 'triage-deploys');
  skill(path.join(bot, 'skills'), 'ops/deploy-check', 'Do it, but check CI first.');
  const u = JSON.parse(fs.readFileSync(path.join(bot, 'skills', '.usage.json'), 'utf8'));
  u['triage-deploys'] = { created_by: 'agent', created_at: '2026-12-17T20:00:00Z', patch_count: 0 };
  u['deploy-check'] = { ...u['deploy-check'], patch_count: 4, last_patched_at: '2026-12-17T21:00:00Z' };
  write(path.join(bot, 'skills', '.usage.json'), JSON.stringify(u));
  const before = fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8');

  // Settings before: the user's skills showed as Ace's "created" (the bug).
  assert.ok(listBotSkills(bot).skills.some((s) => s.name === 'writing' && s.origin === 'created'));
  assert.equal(needsReset(bot), true);

  const dry = resetFromClone(bot, served, { dryRun: true });
  assert.equal(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'), before, 'a dry run writes nothing');
  assert.ok(!fs.existsSync(path.join(bot, BACKUP_DIR)));

  const r = resetFromClone(bot, served, { now: Date.parse('2026-12-18T10:00:00Z') });
  assert.deepEqual({ ...r, at: undefined }, { ...dry, at: undefined });
  assert.equal(r.memoryRemoved, 2);
  assert.equal(r.memoryKept, 1);
  assert.deepEqual(memoryEntries(bot).map((e) => e.text), ['Ace: the user wants deploy cards closed only by hand']);
  assert.equal(r.userRemoved, 1);
  assert.deepEqual(r.skillsMoved, ['writing']);
  assert.deepEqual(r.skillsKept.sort(), ['autonomous-ai-agents/hermes-agent', 'ops/deploy-check', 'triage-deploys']);
  // backups
  const b = path.join(bot, BACKUP_DIR);
  assert.match(fs.readFileSync(path.join(b, 'memories', 'MEMORY.md'), 'utf8'), /payments app/);
  assert.ok(fs.existsSync(path.join(b, 'skills', 'writing', 'SKILL.md')));
  assert.ok(JSON.parse(fs.readFileSync(path.join(b, 'skills', '.usage.json'), 'utf8')).writing);
  assert.ok(fs.existsSync(path.join(b, 'skills', '.curator_ledger.jsonl')));
  assert.equal(fs.readFileSync(path.join(bot, 'config.yaml.pre-0.11.1'), 'utf8'), before);
  // usage: the clone's records out, Ace's own kept; the patched inherited one without created_by
  const nu = JSON.parse(fs.readFileSync(path.join(bot, 'skills', '.usage.json'), 'utf8'));
  assert.deepEqual(Object.keys(nu).sort(), ['deploy-check', 'triage-deploys']);
  assert.equal(nu['deploy-check'].created_by, undefined);
  assert.equal(nu['triage-deploys'].created_by, 'agent');
  // Settings after: created only what Ace made; the patched inherited one as patched; ace-basics bundled
  const shown = Object.fromEntries(listBotSkills(bot).skills.map((s) => [s.name, s.origin]));
  assert.deepEqual(shown, { 'triage-deploys': 'created', 'deploy-check': 'patched', 'ace-basics': 'bundled' });
  // MCP: nothing re-enabled
  assert.deepEqual(reduceBotMcp(bot), []);
  for (const n of ['db', 'mail', 'crm']) assert.equal(yaml(bot).mcp_servers[n].enabled, false, n);
  assert.equal(listDataSources({ servedHome: served, botHome: bot }).every((s) => s.level === 'off'), true);
  // once
  assert.equal(needsReset(bot), false);
  fs.writeFileSync(path.join(bot, 'config.yaml'), `${fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8')}# later edit\n`);
  resetFromClone(bot, served);
  assert.equal(fs.readFileSync(path.join(bot, 'config.yaml.pre-0.11.1'), 'utf8'), before, 'the config backup is written once');
});

test('the library leaves a bot profile out of its targets', () => {
  const { root, served, bot } = world();
  const hermes = path.join(root, 'h');
  fs.mkdirSync(path.join(hermes, 'profiles'), { recursive: true });
  fs.cpSync(served, path.join(hermes, 'profiles', 'work'), { recursive: true });
  fs.cpSync(bot, path.join(hermes, 'profiles', 'default-ace'), { recursive: true });
  write(path.join(hermes, 'profiles', 'default-ace', 'agentbox-ui-mcp.json'), JSON.stringify({ url: 'http://x', tokenFile: 't', bot: 'default-ace' }));
  const ids = discoverTargets({ home: root, hermesHome: hermes, env: {} }).map((t) => t.id);
  assert.ok(ids.includes('hermes:work'));
  assert.ok(!ids.includes('hermes:default-ace'));
});

// ---------- model ----------

test('Ace\'s model: read from and written into his profile; a provider change drops base_url and api_mode; null copies the served model', () => {
  const { served, bot } = world();
  assert.deepEqual(readBotModel(bot), { model: 'big-model', provider: 'anthropic' });
  assert.deepEqual(writeBotModel(bot, { model: 'small-model', provider: 'anthropic' }, served), { model: 'small-model', provider: 'anthropic' });
  assert.equal(yaml(bot).model.base_url, 'https://api.example', 'same provider: endpoint kept');
  writeBotModel(bot, { model: 'other/model', provider: 'openrouter' }, served);
  assert.deepEqual(yaml(bot).model, { default: 'other/model', provider: 'openrouter' });
  // a hand edit in the profile shows up
  const cfg = yaml(bot);
  cfg.model.default = 'edited-by-hand';
  write(path.join(bot, 'config.yaml'), YAML.stringify(cfg));
  assert.deepEqual(readBotModel(bot), { model: 'edited-by-hand', provider: 'openrouter' });
  writeBotModel(bot, null, served);
  assert.deepEqual(yaml(bot).model, yaml(served).model);
  // a bare string model
  write(path.join(bot, 'config.yaml'), 'model: plain-model\n');
  assert.deepEqual(readBotModel(bot), { model: 'plain-model', provider: null });
  writeBotModel(bot, { model: 'm2', provider: 'p2' }, served);
  assert.deepEqual(yaml(bot).model, { default: 'm2', provider: 'p2' });
});

// ---------- 0.11.2: USER.md is entirely the user's ----------

test('0.11.2: the migration empties USER.md even when entries differ slightly from the served profile\'s', () => {
  const { served, bot } = world();
  write(path.join(served, 'memories', 'USER.md'), ['Name: Sam', 'Team: Alex, Kim, Lee'].join(MEMORY_DELIMITER));
  write(path.join(bot, 'memories', 'USER.md'), ['Name: Sam', 'Team: Alex, Kim and Lee'].join(MEMORY_DELIMITER));
  const r = resetFromClone(bot, served, { now: Date.parse('2026-12-18T10:00:00Z') });
  assert.equal(r.userRemoved, 2);
  assert.equal(r.userKept, 0);
  assert.equal(fs.readFileSync(path.join(bot, 'memories', 'USER.md'), 'utf8'), '');
  assert.match(fs.readFileSync(path.join(bot, BACKUP_DIR, 'memories', 'USER.md'), 'utf8'), /Kim and Lee/);
  // Then the 0.11.2 step has nothing left to do, and marks itself done.
  assert.equal(resetLeftoverUser(bot), 0);
  assert.equal(resetLeftoverUser(bot), null);
});

test('0.11.2: a profile migrated by 0.11.1 loses what USER.md kept, once, with a backup; emptied by hand: nothing to do', () => {
  // As 0.11.1 left it: migrated, one entry of the clone kept because its text differed.
  const { served, bot } = world();
  resetFromClone(bot, served, { now: Date.parse('2026-12-18T10:00:00Z') });
  const st = readState(bot);
  st.migration.userRemoved = 5;
  fs.writeFileSync(path.join(bot, 'agentbox-ui-bot.json'), JSON.stringify(st));
  write(path.join(bot, 'memories', 'USER.md'), 'Team: Alex, Kim and Lee');
  assert.equal(resetLeftoverUser(bot, { dryRun: true }), 1);
  assert.equal(fs.readFileSync(path.join(bot, 'memories', 'USER.md'), 'utf8'), 'Team: Alex, Kim and Lee', 'a dry run writes nothing');
  assert.equal(resetLeftoverUser(bot), 1);
  assert.equal(fs.readFileSync(path.join(bot, 'memories', 'USER.md'), 'utf8'), '');
  assert.equal(fs.readFileSync(path.join(bot, BACKUP_DIR, 'USER.md.leftover'), 'utf8'), 'Team: Alex, Kim and Lee');
  assert.equal(readState(bot).migration.userRemoved, 6);
  assert.equal(resetLeftoverUser(bot), null, 'once');
  // Emptied by hand before (with a backup of its own named like ours): kept, nothing removed, marked done.
  const w2 = world();
  resetFromClone(w2.bot, w2.served);
  write(path.join(w2.bot, BACKUP_DIR, 'USER.md.leftover'), 'by hand');
  write(path.join(w2.bot, 'memories', 'USER.md'), '');
  assert.equal(resetLeftoverUser(w2.bot), 0);
  assert.equal(fs.readFileSync(path.join(w2.bot, BACKUP_DIR, 'USER.md.leftover'), 'utf8'), 'by hand');
  assert.equal(resetLeftoverUser(w2.bot), null);
  // A fresh profile (0.11.1 or later) is Ace's own from the start: never touched.
  const w3 = world();
  resetFromClone(w3.bot, w3.served, { fresh: true });
  write(path.join(w3.bot, 'memories', 'USER.md'), 'Ace learned: the user prefers short posts');
  assert.equal(resetLeftoverUser(w3.bot), null);
  assert.match(fs.readFileSync(path.join(w3.bot, 'memories', 'USER.md'), 'utf8'), /short posts/);
});
