import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readUsage } from '../src/usage.mjs';

const NOW = 1_800_000_000;
const DAY = 86400;

function profile(rows) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
  const db = new DatabaseSync(path.join(home, 'state.db'));
  db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, source TEXT, parent_session_id TEXT, started_at REAL, last_activity_at REAL,
    input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, estimated_cost_usd REAL, actual_cost_usd REAL, cost_status TEXT)`);
  const insert = db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const r of rows) insert.run(r.id, r.title ?? null, r.source ?? 'kanban', r.parent ?? null, r.at ?? NOW - 60, null, r.tokens ?? 100, 0, 0, 0, r.cost ?? null, null, r.status ?? 'estimated');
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
  assert.deepEqual(usage.total, { costUsd: 2.85, tokens: 1307, included: 900, unpriced: 7 });
  assert.deepEqual(usage.groups.map((g) => [g.kind, g.name, g.costUsd]), [['routine', undefined, 2], ['chat', undefined, 0.75], ['agent', 'checker', 0.1]]);
  // The chat itself was quiet for 40 days: only what its parts used since counts, under its own title.
  assert.deepEqual(usage.top.slice(0, 2).map((i) => [i.id, i.title, i.costUsd]), [['daily', 'Daily summary', 2], ['chat', 'Invoices', 0.75]]);
});

test('usage: a store without cost columns or without a file reads as nothing used', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
  new DatabaseSync(path.join(home, 'state.db')).exec('CREATE TABLE sessions (id TEXT)');
  assert.deepEqual(readUsage([{ name: 'default', home }], { main: 'default', now: NOW }).groups, []);
});
