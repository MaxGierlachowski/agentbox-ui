import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SpendMeter } from '../src/spend.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'spend-'));

function setup() {
  const dir = tmp();
  const home = tmp();
  const db = new DatabaseSync(path.join(home, 'state.db'));
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, estimated_cost_usd REAL, actual_cost_usd REAL)');
  const clock = { now: new Date(2026, 11, 20) };
  const notices = [];
  const profiles = [{ name: 'default', home }];
  const open = () => new SpendMeter(dir, { profiles: () => profiles, now: () => clock.now, onLimit: (n) => notices.push(n) });
  const chat = (id, usd) => db.prepare('INSERT OR REPLACE INTO sessions VALUES (?, ?, NULL)').run(id, usd);
  return { db, clock, notices, profiles, open, chat };
}

test('spend: counts what was added since the last look, across restarts, and starts at zero each month', () => {
  const { clock, open, chat, db } = setup();
  chat('old', 40);
  assert.equal(open().look().usd, 0, 'what was there before does not count');
  chat('old', 42);
  chat('new', 1);
  assert.equal(open().look().usd, 3);
  db.exec("DELETE FROM sessions WHERE id = 'old'");
  assert.equal(open().look().usd, 3, 'deleting a chat gives nothing back');
  chat('new', 1.5);
  assert.equal(open().look().usd, 3.5);
  clock.now = new Date(2027, 0, 1);
  assert.equal(open().look().usd, 0);
});

test('spend: one notice a month, again after another amount', () => {
  const { clock, notices, open, chat } = setup();
  const meter = open();
  chat('a', 0);
  meter.setLimit(5);
  chat('a', 4);
  meter.look();
  assert.equal(notices.length, 0);
  chat('a', 6);
  meter.look();
  meter.look();
  assert.deepEqual(notices, [{ usd: 6, limit: 5 }]);
  meter.setLimit(10);
  chat('a', 11);
  meter.look();
  assert.equal(notices.length, 2);
  clock.now = new Date(2027, 0, 2);
  meter.look();
  chat('a', 25);
  meter.look();
  assert.equal(notices.length, 3);
  for (const bad of [0, -1, '5', NaN, undefined]) assert.throws(() => meter.setLimit(bad), { status: 400 });
});

test('spend: a store that cannot be read is not counted twice later', () => {
  const { profiles, open, chat } = setup();
  chat('a', 10);
  const meter = open();
  meter.look();
  const [{ home }] = profiles;
  profiles[0].home = '/nowhere';
  meter.look();
  profiles[0].home = home;
  assert.equal(meter.look().usd, 0);
});
