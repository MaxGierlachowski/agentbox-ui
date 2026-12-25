// Heute "routines" and "active tasks" rows: active cron jobs with purpose/schedule/last
// status/next run, and Hermes Kanban's own running/blocked tasks by title -- both read-only, surfaced through
// HermesAdmin.routines() (direct file read, like jobs()) and HermesAdmin.kanbanActive() (fake exec, matching
// kanban-stats.test.mjs's own convention: never a real CLI call in tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HermesAdmin } from '../src/hermes-admin.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-routines-'));
const fakeExec = (stdout, err = null) => (bin, args, opts, cb) => cb(err, stdout, '');

function jobsRig(jobs) {
  const served = tmp();
  fs.mkdirSync(path.join(served, 'cron'));
  fs.writeFileSync(path.join(served, 'cron', 'jobs.json'), JSON.stringify({ jobs }));
  return new HermesAdmin({ bin: 'hermes', homes: () => ({ served, own: null }) });
}

test('routines: purpose from the job name, schedule/last status/next run straight from jobs.json', () => {
  const a = jobsRig([
    { id: 'abc123', name: 'nightly-digest', enabled: true, schedule: { display: '0 7 * * *' }, last_status: 'ok', next_run_at: '2026-12-21T07:00:00+01:00' },
  ]);
  assert.deepEqual(a.routines(), [{ id: 'abc123', purpose: 'nightly-digest', schedule: '0 7 * * *', lastStatus: 'ok', nextRunAt: '2026-12-21T07:00:00+01:00' }]);
});

test('routines: an unnamed job falls back to its id as the purpose', () => {
  const a = jobsRig([{ id: 'def456', enabled: true, schedule: { expr: '*/5 * * * *' } }]);
  assert.equal(a.routines()[0].purpose, 'def456');
});

test('routines: paused or disabled jobs are left out -- only active routines show', () => {
  const a = jobsRig([
    { id: 'paused1', name: 'p', enabled: true, paused_at: '2026-12-01T00:00:00Z' },
    { id: 'off1', name: 'o', enabled: false },
    { id: 'on1', name: 'active one', enabled: true },
  ]);
  assert.deepEqual(a.routines().map((r) => r.id), ['on1']);
});

test('routines: no cron/jobs.json (no board yet) is an empty list, never throws', () => {
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: tmp(), own: null }) });
  assert.deepEqual(a.routines(), []);
});

test('kanbanActive: running and blocked task id/title lists from two `kanban list --json` calls', async () => {
  const calls = [];
  const exec = (bin, args, opts, cb) => {
    calls.push(args);
    const status = args[args.indexOf('--status') + 1];
    const out = status === 'running'
      ? JSON.stringify([{ id: 't1', title: 'Fix the thing', status: 'running' }])
      : JSON.stringify([{ id: 't2', title: 'Needs review', status: 'blocked' }]);
    cb(null, out, '');
  };
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: '/tmp/served', own: null }), exec });
  assert.deepEqual(await a.kanbanActive(), {
    running: [{ id: 't1', title: 'Fix the thing' }],
    blocked: [{ id: 't2', title: 'Needs review' }],
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].slice(0, 2), ['kanban', 'list']);
});

test('kanbanActive: an untitled task falls back to its id', async () => {
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: '/tmp/served', own: null }), exec: fakeExec(JSON.stringify([{ id: 't3' }])) });
  const r = await a.kanbanActive();
  assert.equal(r.running[0].title, 't3');
});

test('kanbanActive: the CLI failing (not installed, no board) is null, never throws', async () => {
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: '/tmp/served', own: null }), exec: fakeExec('', new Error('ENOENT')) });
  assert.equal(await a.kanbanActive(), null);
});

test('kanbanActive: unparsable stdout is null, never throws', async () => {
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: '/tmp/served', own: null }), exec: fakeExec('not json') });
  assert.equal(await a.kanbanActive(), null);
});

test('kanbanActive: a tenant filters both `kanban list` calls to that tenant, via the CLI\'s own --tenant flag', async () => {
  const calls = [];
  const exec = (bin, args, opts, cb) => { calls.push(args); cb(null, '[]', ''); };
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: '/tmp/served', own: null }), exec });
  await a.kanbanActive('served', 'acme');
  assert.equal(calls.length, 2);
  for (const args of calls) assert.deepEqual(args.slice(args.indexOf('--tenant'), args.indexOf('--tenant') + 2), ['--tenant', 'acme']);
});

test('kanbanActive: no tenant (default) never adds --tenant, so every task keeps showing (upstream default)', async () => {
  const calls = [];
  const exec = (bin, args, opts, cb) => { calls.push(args); cb(null, '[]', ''); };
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served: '/tmp/served', own: null }), exec });
  await a.kanbanActive();
  for (const args of calls) assert.equal(args.includes('--tenant'), false);
});

test('automations: the paused ones too, and one tap calls the CLI for that job only, a run is not waited for', async () => {
  const served = tmp();
  fs.mkdirSync(path.join(served, 'cron'));
  fs.writeFileSync(path.join(served, 'cron', 'jobs.json'), JSON.stringify({ jobs: [{ id: 'abc123', name: 'digest', enabled: true, paused_at: '2026-12-01T00:00:00Z', prompt: 'Sum up', last_error: 'Hermes stopped' }] }));
  const calls = [];
  let refused = null;
  const exec = (bin, args, opts, cb) => { calls.push(args); if (args[1] !== 'run' || refused) cb(refused, '', 'no gateway'); };
  const a = new HermesAdmin({ bin: 'hermes', homes: () => ({ served, own: null }), exec, startMs: 20 });
  assert.deepEqual(a.automations().map((j) => [j.name, j.active, j.prompt, j.lastError]), [['digest', false, 'Sum up', 'Agentbox stopped']]);
  await a.automation('resume', 'abc123');
  await a.automation('run', 'abc123');
  await assert.rejects(a.automation('edit', 'abc123'), /op: pause/);
  await assert.rejects(a.automation('run', 'other1'), /no cron job/);
  assert.deepEqual(calls, [['cron', 'resume', 'abc123'], ['cron', 'run', 'abc123']]);
  refused = new Error('exit 1');
  await assert.rejects(a.automation('run', 'abc123'), /no gateway/, 'a run that does not start says so');
});
