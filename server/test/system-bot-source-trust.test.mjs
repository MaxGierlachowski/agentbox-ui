// Hermes' trust tier of Ace's data sources (ADR 0035 addendum): the user's choice (full, untrusted) or none
// ("Automatisch" = full). A new grant is full whatever the annotations. A grant from before keeps its tier on start
// and on an override regrant; it becomes full only by the user's click (a choice, "Freigeben" again, "Empfohlen").
// An explicit `untrusted` always wins. The include list stays the boundary whatever the tier; Ace's own Hermes
// administration cannot reach it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { setDataSource, setOverrides, setTrust, recommended, reduceBotMcp, readState, listDataSources, legacyTier, TRUST_LEVELS, AUTO_TRUST } from '../src/system-bot-sources.mjs';
import { HermesAdmin, lockedKey } from '../src/hermes-admin.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ace-trust-'));
const json = (o) => JSON.stringify(o);

const TOOLS = [
  { name: 'execute_sql', annotations: { readOnlyHint: false } },
  { name: 'list_tables', annotations: { readOnlyHint: true } },
  { name: 'describe_table', annotations: { readOnlyHint: true } },
  { name: 'get_schema' },
  { name: 'drop_table', annotations: { destructiveHint: true } },
  { name: 'get_secret' },
];

function homes({ servedDb = { command: 'db-mcp' } } = {}) {
  const served = tmp();
  const bot = tmp();
  fs.writeFileSync(path.join(served, 'config.yaml'), YAML.stringify({ mcp_servers: { db: servedDb, docs: { url: 'https://docs.invalid/mcp' } } }));
  fs.mkdirSync(path.join(served, 'cache'));
  fs.writeFileSync(path.join(served, 'cache', 'mcp_schema_cache.json'), json({ db: { tools: TOOLS, written_at: 1797600000 }, docs: { tools: [{ name: 'search_docs', annotations: { readOnlyHint: true } }, { name: 'update_doc' }], written_at: 1797600000 } }));
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify({ mcp_servers: { 'agentbox-ui': { command: 'x' } } }));
  return { served, bot };
}
const entry = (bot, name) => YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8')).mcp_servers[name];
// A grant as the release before wrote it for tools that are all annotated read-only: `untrusted`, no choice.
function oldGrant(bot, served, name, tools) {
  setDataSource({ botHome: bot, servedHome: served, name, level: 'read', tools });
  const st = readState(bot);
  st.grants[name].trust = 'untrusted';
  fs.writeFileSync(path.join(bot, 'agentbox-ui-bot.json'), json(st));
  const doc = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'));
  doc.mcp_servers[name].trust = 'untrusted';
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify(doc));
}
const source = (served, bot, name) => listDataSources({ servedHome: served, botHome: bot }).find((s) => s.name === name);

test('trust: a new grant is full ("Automatisch"), even when every granted tool is annotated read-only', () => {
  const { served, bot } = homes();
  assert.equal(AUTO_TRUST, 'full');
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables', 'describe_table'] });
  assert.equal(entry(bot, 'db').trust, 'full');
  assert.equal(readState(bot).grants.db.trust, 'full');
  assert.equal(readState(bot).grants.db.computed, undefined, 'no computed bookkeeping');
  assert.deepEqual(entry(bot, 'db').tools.include, ['describe_table', 'list_tables']);
  const s = source(served, bot, 'db');
  assert.deepEqual([s.trust, s.trustChoice], ['full', null]);
  assert.equal('trustComputed' in s, false);
  recommended({ botHome: bot, servedHome: served, apply: true });
  assert.equal(entry(bot, 'docs').trust, 'full', 'Empfohlen grants full too');
  assert.deepEqual(reduceBotMcp(bot, served), []);
});

test('trust: set full, untrusted and back to automatic (full); the include list never changes', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables', 'get_schema'] });
  const r = setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'untrusted' });
  assert.deepEqual(r, { name: 'db', choice: 'untrusted', trust: 'untrusted', applied: true });
  assert.equal(entry(bot, 'db').trust, 'untrusted');
  assert.equal(readState(bot).trust.db.level, 'untrusted');
  assert.deepEqual(source(served, bot, 'db').trustChoice, 'untrusted');
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'full' });
  assert.equal(entry(bot, 'db').trust, 'full');
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'untrusted' });
  assert.deepEqual(setTrust({ botHome: bot, servedHome: served, name: 'db', trust: null }), { name: 'db', choice: null, trust: 'full', applied: true });
  assert.equal(entry(bot, 'db').trust, 'full', '"Automatisch" after another choice is full');
  assert.equal(readState(bot).trust.db, undefined);
  assert.deepEqual(entry(bot, 'db').tools.include, ['get_schema', 'list_tables'], 'the include list is untouched throughout');
});

test('trust: an old untrusted grant stays untrusted on start and on override regrants — no silent migration', () => {
  const { served, bot } = homes();
  oldGrant(bot, served, 'db', ['list_tables', 'describe_table']);
  const cfg = fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8');
  assert.deepEqual(reduceBotMcp(bot, served), []);
  assert.equal(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'), cfg);
  // Shown as it is: untrusted, no choice (the UI says its calls are refused).
  assert.deepEqual([source(served, bot, 'db').trust, source(served, bot, 'db').trustChoice], ['untrusted', null]);
  // Overrides grant again with other tools: the tier stays.
  setOverrides({ botHome: bot, servedHome: served, name: 'db', deny: ['describe_table'] });
  assert.deepEqual(entry(bot, 'db').tools.include, ['list_tables']);
  assert.equal(entry(bot, 'db').trust, 'untrusted');
  setOverrides({ botHome: bot, servedHome: served, name: 'db', allow: ['execute_sql'] });
  assert.deepEqual(entry(bot, 'db').tools.include, ['execute_sql', 'list_tables']);
  assert.equal(entry(bot, 'db').trust, 'untrusted');
  assert.equal(readState(bot).grants.db.trust, 'untrusted');
  assert.deepEqual(reduceBotMcp(bot, served), []);
  // A hand edit to full is put back on start.
  const doc = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'));
  doc.mcp_servers.db.trust = 'full';
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify(doc));
  assert.deepEqual(reduceBotMcp(bot, served), [{ server: 'db', change: 'trust: untrusted' }]);
});

test('trust: an old untrusted grant becomes full by the user\'s click — "Freigeben" again, "Empfohlen" or "Automatisch"', () => {
  for (const click of ['regrant', 'recommended', 'automatic', 'full']) {
    const { served, bot } = homes();
    oldGrant(bot, served, 'db', ['list_tables']);
    if (click === 'regrant') setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
    if (click === 'recommended') recommended({ botHome: bot, servedHome: served, apply: true });
    if (click === 'automatic') setTrust({ botHome: bot, servedHome: served, name: 'db', trust: null });
    if (click === 'full') setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'full' });
    assert.equal(entry(bot, 'db').trust, 'full', click);
    assert.equal(readState(bot).grants.db.trust, 'full', click);
    assert.deepEqual(reduceBotMcp(bot, served), [], click);
  }
});

test('trust: the user\'s untrusted wins over regrants, overrides, "Empfohlen", off → on and start', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'untrusted' });
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables', 'get_schema'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted', 'regrant');
  setOverrides({ botHome: bot, servedHome: served, name: 'db', deny: ['get_schema'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted', 'overrides');
  recommended({ botHome: bot, servedHome: served, apply: true });
  assert.equal(entry(bot, 'db').trust, 'untrusted', 'Empfohlen');
  assert.equal(entry(bot, 'docs').trust, 'full', 'the other source has no choice');
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'off' });
  assert.equal(readState(bot).trust.db.level, 'untrusted');
  assert.equal(source(served, bot, 'db').trust, null, 'not granted: no tier shown');
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted', 'off → on');
  const doc = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'));
  doc.mcp_servers.db.trust = 'full';
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify(doc));
  assert.deepEqual(reduceBotMcp(bot, served), [{ server: 'db', change: 'trust: untrusted' }], 'start');
});

test('trust: a user choice of full survives overrides, off → on and start', () => {
  const { served, bot } = homes();
  oldGrant(bot, served, 'db', ['list_tables']);
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'full' });
  setOverrides({ botHome: bot, servedHome: served, name: 'db', allow: ['execute_sql'] });
  assert.equal(entry(bot, 'db').trust, 'full');
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'off' });
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  assert.equal(entry(bot, 'db').trust, 'full');
  assert.deepEqual(reduceBotMcp(bot, served), []);
});

test('trust: pre-0.12 grants without a stored tier keep the tier the reduction has always given them', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  setDataSource({ botHome: bot, servedHome: served, name: 'docs', level: 'read', tools: ['search_docs'] });
  const st = readState(bot);
  for (const n of ['db', 'docs']) delete st.grants[n].trust;
  fs.writeFileSync(path.join(bot, 'agentbox-ui-bot.json'), json(st));
  // All granted tools annotated → untrusted, as before this release.
  assert.deepEqual(reduceBotMcp(bot, served), [{ server: 'db', change: 'trust: untrusted' }, { server: 'docs', change: 'trust: untrusted' }]);
  assert.equal(legacyTier(['list_tables'], TOOLS), 'untrusted');
  assert.equal(legacyTier(['list_tables', 'get_schema'], TOOLS), 'full');
  // An override regrant keeps what the reduction wrote.
  setOverrides({ botHome: bot, servedHome: served, name: 'db', allow: ['execute_sql'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted');
});

test('trust: on an ungranted source the choice is only kept; the server stays off and nothing is written', () => {
  const { served, bot } = homes();
  const before = fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8');
  const r = setTrust({ botHome: bot, servedHome: served, name: 'docs', trust: 'untrusted' });
  assert.deepEqual(r, { name: 'docs', choice: 'untrusted', trust: null, applied: false });
  assert.equal(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'), before);
  assert.equal(readState(bot).grants?.docs, undefined);
  setDataSource({ botHome: bot, servedHome: served, name: 'docs', level: 'read', tools: ['search_docs'] });
  assert.equal(entry(bot, 'docs').trust, 'untrusted', 'the kept choice applies at the grant');
  // A server that is off in Ace's profile (granted before, switched off by hand) is not switched on either.
  oldGrant(bot, served, 'db', ['list_tables']);
  const doc = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'));
  doc.mcp_servers.db.enabled = false;
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify(doc));
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'full' });
  assert.equal(entry(bot, 'db').enabled, false);
  assert.equal(entry(bot, 'db').trust, 'untrusted');
});

test('trust: strict input — only full, untrusted or null; unknown server 404; the board tools 400', () => {
  const { served, bot } = homes();
  oldGrant(bot, served, 'db', ['list_tables']);
  const stateBefore = fs.readFileSync(path.join(bot, 'agentbox-ui-bot.json'), 'utf8');
  for (const bad of ['FULL', 'Full', 'trusted', 'yes', '', true, 1, undefined, {}, ['full'], ' full']) {
    assert.throws(() => setTrust({ botHome: bot, servedHome: served, name: 'db', trust: bad }), (e) => e.status === 400, String(bad));
  }
  assert.throws(() => setTrust({ botHome: bot, servedHome: served, name: 'nope', trust: 'full' }), (e) => e.status === 404);
  assert.throws(() => setTrust({ botHome: bot, servedHome: served, name: 'agentbox-ui', trust: 'full' }), (e) => e.status === 400);
  assert.equal(fs.readFileSync(path.join(bot, 'agentbox-ui-bot.json'), 'utf8'), stateBefore, 'nothing written on a refusal');
  assert.equal(entry(bot, 'db').trust, 'untrusted');
  assert.deepEqual(TRUST_LEVELS, ['full', 'untrusted']);
});

test('trust: the served profile\'s own trust key never reaches Ace\'s profile', () => {
  let { served, bot } = homes({ servedDb: { command: 'db-mcp', trust: 'untrusted' } });
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  assert.equal(entry(bot, 'db').trust, 'full', 'the grant\'s own tier, not the served profile\'s');
  ({ served, bot } = homes({ servedDb: { command: 'db-mcp', trust: 'full' } }));
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'untrusted' });
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted', 'a full in the served profile does not lift the user\'s choice');
});

test('trust: Ace\'s Hermes administration cannot set it — mcp_servers of his own profile are locked', async () => {
  for (const key of ['mcp_servers.db.trust', 'mcp_servers.db', 'mcp_servers']) assert.match(lockedKey(key, 'own'), /guardrails/, key);
  const own = tmp();
  fs.writeFileSync(path.join(own, 'config.yaml'), YAML.stringify({ mcp_servers: { db: { command: 'db-mcp', trust: 'untrusted' } } }));
  let ran = 0;
  const exec = (_bin, _args, _opts, cb) => { ran++; setImmediate(() => cb(null, 'ok', '')); };
  const admin = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: tmp(), own }), named: () => own, exec });
  await assert.rejects(() => admin.config('set', 'mcp_servers.db.trust', 'full', 'own'), (e) => e.status === 403);
  await assert.rejects(() => admin.config('unset', 'mcp_servers.db.trust', null, 'own'), (e) => e.status === 403);
  assert.equal(ran, 0, 'Hermes was never called');
  assert.equal(YAML.parse(fs.readFileSync(path.join(own, 'config.yaml'), 'utf8')).mcp_servers.db.trust, 'untrusted');
});
