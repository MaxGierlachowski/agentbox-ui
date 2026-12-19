// Heute view (14 §7.2): `hermes kanban stats --json` surfaced read-only through HermesAdmin.kanbanStats(),
// run with a fake exec (never a real CLI call in tests, matching hermes-admin.mjs's own convention).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HermesAdmin } from '../src/hermes-admin.mjs';

const admin = (exec) => new HermesAdmin({ bin: 'hermes', homes: () => ({ served: '/tmp/served', own: null }), exec });
const fakeExec = (stdout, err = null) => (bin, args, opts, cb) => cb(err, stdout, '');

test('kanbanStats: by_status counts from a real-shaped --json payload', async () => {
  const out = JSON.stringify({ by_status: { blocked: 8, done: 62, running: 3, scheduled: 1, todo: 23, triage: 2 }, oldest_ready_age_seconds: null, now: 1797687404 });
  const a = admin(fakeExec(out));
  assert.deepEqual(await a.kanbanStats(), { running: 3, blocked: 8, todo: 23, triage: 2, done: 62 });
});

test('kanbanStats: a missing by_status key becomes 0, not undefined', async () => {
  const a = admin(fakeExec(JSON.stringify({ by_status: { running: 1 } })));
  assert.deepEqual(await a.kanbanStats(), { running: 1, blocked: 0, todo: 0, triage: 0, done: 0 });
});

test('kanbanStats: the CLI failing (not installed, no board) is null, never throws', async () => {
  const a = admin(fakeExec('', new Error('ENOENT')));
  assert.equal(await a.kanbanStats(), null);
});

test('kanbanStats: unparsable stdout is null, never throws', async () => {
  const a = admin(fakeExec('not json'));
  assert.equal(await a.kanbanStats(), null);
});

test('kanbanStats: the exec call shape -- kanban stats --json with HERMES_HOME of the served profile', async () => {
  let seen = null;
  const a = admin((bin, args, opts, cb) => { seen = { bin, args, env: opts.env }; cb(null, JSON.stringify({ by_status: {} }), ''); });
  await a.kanbanStats('served');
  assert.equal(seen.bin, 'hermes');
  assert.deepEqual(seen.args, ['kanban', 'stats', '--json']);
  assert.equal(seen.env.HERMES_HOME, '/tmp/served');
});
