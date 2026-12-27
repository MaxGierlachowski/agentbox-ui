import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Prices, fromModelsDev, fromOpenRouter } from '../src/prices.mjs';
import { readUsage } from '../src/usage.mjs';

const NOW = 1_800_000_000;
const DAY = 86400;

function profile(rows) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
  const db = new DatabaseSync(path.join(home, 'state.db'));
  db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, source TEXT, parent_session_id TEXT, started_at REAL, last_activity_at REAL,
    input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, estimated_cost_usd REAL, actual_cost_usd REAL, cost_status TEXT, model TEXT)`);
  const insert = db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const r of rows) insert.run(r.id, r.title ?? null, r.source ?? 'kanban', r.parent ?? null, r.at ?? NOW - 60, null, r.tokens ?? 100, r.out ?? 0, r.read ?? 0, r.write ?? 0, r.cost ?? null, r.billed ?? null, r.status ?? 'estimated', r.model ?? null);
  db.close();
  return home;
}

test('usage: chats, routines and other assistants, sub-sessions belong to their chat', () => {
  const main = profile([
    { id: 'chat', title: 'Invoices', cost: 1, at: NOW - 40 * DAY },
    { id: 'part', parent: 'chat', cost: 0.5 },
    { id: 'sub', parent: 'part', cost: 0.25, source: 'subagent' },
    { id: 'daily', title: 'Daily summary', source: 'cron', cost: 2 },
    { id: 'plan', cost: 0, status: 'included', tokens: 900 },
    { id: 'free', cost: 0, status: 'unknown', tokens: 7 },
    { id: 'unused', tokens: 0 },
  ]);
  const checker = profile([{ id: 'x', cost: 0.1 }]);
  const usage = readUsage([{ name: 'default', home: main }, { name: 'checker', home: checker }, { name: 'gone', home: '/nowhere' }], { main: 'default', days: 30, now: NOW });
  assert.deepEqual(usage.total, { costUsd: 2.85, worthUsd: 0, tokens: 1307, included: 900, unpriced: 7 });
  assert.deepEqual(usage.groups.map((g) => [g.kind, g.name, g.costUsd]), [['routine', undefined, 2], ['chat', undefined, 0.75], ['agent', 'checker', 0.1]]);
  // The chat itself was quiet for 40 days: only what its parts used since counts, under its own title.
  assert.deepEqual(usage.top.slice(0, 2).map((i) => [i.id, i.title, i.costUsd]), [['daily', 'Daily summary', 2], ['chat', 'Invoices', 0.75]]);
});

test('usage: a store without cost columns or without a file reads as nothing used', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
  new DatabaseSync(path.join(home, 'state.db')).exec('CREATE TABLE sessions (id TEXT)');
  assert.deepEqual(readUsage([{ name: 'default', home }], { main: 'default', now: NOW }).groups, []);
});

const MODELS_DEV = {
  someone: { models: { 'claude-opus-5-6': { cost: { input: 99, output: 99 } } } },
  anthropic: { models: { 'claude-opus-5-6': { cost: { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 } }, 'claude-free': {} } },
};
const OPENROUTER = { data: [{ id: 'anthropic/claude-opus-5.6', pricing: { prompt: '0.000005', completion: '0.000025', input_cache_read: '0.0000005', input_cache_write: '0.00000625' } }] };
const OPUS = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 };

test('prices: the maker counts, OpenRouter gives the same figures', () => {
  assert.deepEqual(fromModelsDev(MODELS_DEV), { 'claude-opus-5-6': OPUS });
  assert.deepEqual(fromOpenRouter(OPENROUTER), { 'claude-opus-5-6': OPUS });
});

test('prices: once a day, OpenRouter when models.dev fails, the last ones when both do', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prices-'));
  const asked = [];
  const clock = { now: NOW * 1000 };
  let up = ['openrouter.ai'];
  const fetch = async (url) => {
    const { host } = new URL(url);
    asked.push(host);
    if (!up.includes(host)) throw new Error('offline');
    return { ok: true, json: async () => (host === 'models.dev' ? MODELS_DEV : OPENROUTER) };
  };
  const prices = new Prices(dir, { fetch, now: () => clock.now, log: () => {} });
  await prices.refresh();
  await prices.refresh();
  assert.deepEqual(asked, ['models.dev', 'openrouter.ai']);
  assert.deepEqual(prices.view(), { at: clock.now, source: 'OpenRouter' });
  up = [];
  clock.now += DAY * 1000;
  await prices.refresh();
  await prices.refresh();
  assert.equal(asked.length, 4, 'after a failure it waits an hour');
  assert.equal(new Prices(dir, { fetch }).view().source, 'OpenRouter', 'the last ones stay, also after a restart');
  up = ['models.dev'];
  clock.now += 3600e3;
  await prices.refresh();
  assert.equal(prices.view().source, 'models.dev');
});

test('usage: list prices, what a plan covers, and the box\'s own runs left out', async () => {
  const prices = new Prices(fs.mkdtempSync(path.join(os.tmpdir(), 'prices-')), { fetch: async () => ({ ok: true, json: async () => MODELS_DEV }), now: () => NOW * 1000 });
  await prices.refresh();
  // 1M input at 5, 100k output at 25, 2M read from the cache at 0.50, 400k written at 6.25: 5 + 2.5 + 1 + 2.5.
  const used = { model: 'claude-opus-5-6', tokens: 1e6, out: 1e5, read: 2e6, write: 4e5 };
  const home = profile([
    { id: 'key', ...used, cost: 3 },
    { id: 'plan', ...used, status: 'included', cost: 0 },
    { id: 'billed', ...used, billed: 1.5 },
    { id: 'other', model: 'x/unknown', cost: 0.25 },
    { id: 'probe', source: 'tool', ...used },
    { id: 'probe-part', parent: 'probe', ...used },
  ]);
  const { total, top, prices: from } = readUsage([{ name: 'default', home }], { main: 'default', now: NOW, prices });
  assert.deepEqual([total.costUsd, total.worthUsd], [12.75, 11]);
  assert.deepEqual(top.map((i) => i.id).sort(), ['billed', 'key', 'other', 'plan']);
  assert.deepEqual(from, { at: NOW * 1000, source: 'models.dev' });
});
