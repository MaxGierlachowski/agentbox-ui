// Hermes' trust tier of Ace's data sources, chosen by the user (ADR 0035 addendum): full, untrusted, or none
// (the computed tier). The choice lives in the bot state and survives regrants, overrides, "Empfohlen", switching
// off and on and the reduction on every backend start; the include list stays the boundary whatever the tier;
// existing grants do not change by themselves; Ace's own Hermes administration cannot reach it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { setDataSource, setOverrides, setTrust, recommended, reduceBotMcp, readState, listDataSources, trustFor, TRUST_LEVELS } from '../src/system-bot-sources.mjs';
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
const source = (served, bot, name) => listDataSources({ servedHome: served, botHome: bot }).find((s) => s.name === name);

test('trust: set full, untrusted and back to computed on a granted source; the include list never changes', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables', 'describe_table'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted', 'computed: every granted tool is annotated');
  let s = source(served, bot, 'db');
  assert.deepEqual([s.trust, s.trustChoice, s.trustComputed], ['untrusted', null, 'untrusted']);

  const r = setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'full' });
  assert.deepEqual(r, { name: 'db', choice: 'full', trust: 'full', applied: true });
  assert.equal(entry(bot, 'db').trust, 'full');
  assert.deepEqual(entry(bot, 'db').tools.include, ['describe_table', 'list_tables']);
  assert.equal(readState(bot).trust.db.level, 'full');
  assert.equal(readState(bot).grants.db.trust, 'full');
  s = source(served, bot, 'db');
  assert.deepEqual([s.trust, s.trustChoice, s.trustComputed], ['full', 'full', 'untrusted']);

  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'untrusted' });
  assert.equal(entry(bot, 'db').trust, 'untrusted');
  assert.equal(source(served, bot, 'db').trustChoice, 'untrusted');

  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: null });
  assert.equal(entry(bot, 'db').trust, 'untrusted', 'back to the computed tier');
  assert.equal(readState(bot).trust.db, undefined);
  assert.equal(source(served, bot, 'db').trustChoice, null);
  assert.deepEqual(entry(bot, 'db').tools.include, ['describe_table', 'list_tables'], 'the include list is untouched throughout');
});

test('trust: back to computed works for a grant from before this release (no stored computed tier)', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables', 'get_schema'] });
  const st = readState(bot);
  delete st.grants.db.computed;
  fs.writeFileSync(path.join(bot, 'agentbox-ui-bot.json'), json(st));
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'untrusted' });
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: null });
  assert.equal(entry(bot, 'db').trust, 'full', 'worked out again from the tool cache: get_schema is not annotated');
});

test('trust: the choice survives the reduction on start, overrides, "Empfohlen" and switching off and on', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'full' });

  // A hand edit of the profile is put back on the next backend start.
  const doc = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'));
  doc.mcp_servers.db.trust = 'untrusted';
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify(doc));
  assert.deepEqual(reduceBotMcp(bot, served), [{ server: 'db', change: 'trust: full' }]);
  assert.deepEqual(reduceBotMcp(bot, served), [], 'idempotent');

  // Overrides grant again: the choice stays.
  setOverrides({ botHome: bot, servedHome: served, name: 'db', deny: ['describe_table'] });
  assert.equal(entry(bot, 'db').trust, 'full');
  assert.deepEqual(entry(bot, 'db').tools.include, ['list_tables']);

  // "Empfohlen" grants again with every read tool: the choice stays, and the other source keeps its computed tier.
  recommended({ botHome: bot, servedHome: served, apply: true });
  assert.equal(entry(bot, 'db').trust, 'full');
  assert.deepEqual(entry(bot, 'db').tools.include, ['get_schema', 'list_tables'], 'only read tools, never execute_sql, drop_table or get_secret');
  assert.equal(entry(bot, 'docs').trust, 'untrusted');

  // Off and on again: the grant goes, the choice stays and comes back with the next grant.
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'off' });
  assert.equal(entry(bot, 'db').enabled, false);
  assert.equal(readState(bot).grants.db, undefined);
  assert.equal(readState(bot).trust.db.level, 'full');
  assert.equal(source(served, bot, 'db').trust, null, 'not granted: no tier shown');
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  assert.equal(entry(bot, 'db').trust, 'full');
});

test('trust: the user can choose untrusted for a source whose computed tier is full, and it holds', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['get_schema'] });
  assert.equal(entry(bot, 'db').trust, 'full');
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'untrusted' });
  assert.equal(entry(bot, 'db').trust, 'untrusted');
  assert.deepEqual(reduceBotMcp(bot, served), []);
  setOverrides({ botHome: bot, servedHome: served, name: 'db', allow: ['execute_sql'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted');
});

test('trust: on an ungranted source the choice is only kept; the server stays off and nothing is written', () => {
  const { served, bot } = homes();
  const before = fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8');
  const r = setTrust({ botHome: bot, servedHome: served, name: 'docs', trust: 'full' });
  assert.deepEqual(r, { name: 'docs', choice: 'full', trust: null, applied: false });
  assert.equal(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'), before);
  assert.equal(readState(bot).grants?.docs, undefined);
  // A server that is off in Ace's profile (granted before, switched off by hand) is not switched on either.
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  const doc = YAML.parse(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'));
  doc.mcp_servers.db.enabled = false;
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify(doc));
  setTrust({ botHome: bot, servedHome: served, name: 'db', trust: 'full' });
  assert.equal(entry(bot, 'db').enabled, false);
  assert.equal(entry(bot, 'db').trust, 'untrusted');
});

test('trust: strict input — only full, untrusted or null; unknown server 404; the board tools 400', () => {
  const { served, bot } = homes();
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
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

test('trust: existing grants do not change on start — no migration to full', () => {
  const { served, bot } = homes();
  // A grant as the release before wrote it: trust in the grant, no computed tier, no choice.
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  setDataSource({ botHome: bot, servedHome: served, name: 'docs', level: 'read', tools: ['search_docs'] });
  const st = readState(bot);
  for (const n of ['db', 'docs']) delete st.grants[n].computed;
  delete st.trust;
  fs.writeFileSync(path.join(bot, 'agentbox-ui-bot.json'), json(st));
  const cfg = fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8');
  assert.deepEqual(reduceBotMcp(bot, served), []);
  assert.equal(fs.readFileSync(path.join(bot, 'config.yaml'), 'utf8'), cfg);
  assert.equal(entry(bot, 'db').trust, 'untrusted');
  assert.equal(entry(bot, 'docs').trust, 'untrusted');
  assert.equal(source(served, bot, 'db').trustComputed, 'untrusted', 'shown as computed: it was');
  // The default itself is unchanged in this release.
  assert.equal(trustFor(['list_tables'], TOOLS), 'untrusted');
});

test('trust: the served profile\'s own trust key never reaches Ace\'s profile', () => {
  const { served, bot } = homes({ servedDb: { command: 'db-mcp', trust: 'full' } });
  setDataSource({ botHome: bot, servedHome: served, name: 'db', level: 'read', tools: ['list_tables'] });
  assert.equal(entry(bot, 'db').trust, 'untrusted');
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
