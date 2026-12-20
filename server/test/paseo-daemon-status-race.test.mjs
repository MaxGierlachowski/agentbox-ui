// Unit test for Paseo#connectDaemon's "optional helper" path (mode 'mcp', subscribe: false), which the mcp
// branch of connect() fires without awaiting it (transcripts + deep link only, ADR 0033). Bug: on success it
// only flips this.daemonOk, with no 'status' event — so source.mjs's report(), called once right after
// connectMcp() resolves (before the daemon's own connect() settles), permanently bakes in "daemon not
// reachable" even once the daemon connects a moment later. Reproduces the live symptom (GAP card
// t_b67bf73a): the plugin keeps reporting a reachable daemon as unreachable after every restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// Redirects the optional '@getpaseo/client' dependency to a fake client BEFORE Paseo (and its dynamic
// import of that package) loads. Without this, connectDaemon() dynamically imports the real optional
// package, which tries to reach ws://127.0.0.1:1/ws and never settles (real reconnect-forever logic),
// hanging this test file and leaking an open handle that keeps the process alive past the test runner's
// own timeout. node --test isolates each test file into its own process, so registering the hook here
// does not leak into other test files.
import './helpers/fake-paseo-client-hook.mjs';
import { Paseo } from '../plugins/paseo/host/paseo.mjs';

const until = async (fn, ms = 2000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 10)); }
};

test('connectDaemon success (subscribe: false) reports daemonOk once the delayed connect settles', async () => {
  const paseo = new Paseo({ url: 'ws://127.0.0.1:1/ws' });
  // Simulate the state connect() is in right after connectMcp() resolved and kicked off the optional helper.
  paseo.mode = 'mcp';
  paseo.connected = true;
  const statusEvents = [];
  paseo.on('status', (ok) => statusEvents.push(ok));

  const p = paseo.connectDaemon({ subscribe: false });
  // Right away (before the fake client's delayed connect() resolves), daemonOk must still read false: this is
  // the exact moment source.mjs's report() runs today, baking in "daemon not reachable" for good.
  assert.equal(paseo.daemonOk, false, 'connect() has not settled yet');
  await p;

  assert.equal(paseo.daemonOk, true, 'the daemon connection itself did succeed');
  assert.ok(await until(() => statusEvents.length > 0), 'a status event must fire once daemonOk flips true, so report() re-runs and the UI stops showing a stale "daemon not reachable"');
});

test('connectDaemon failure (subscribe: false) still surfaces a status event and lastError for diagnostics', async () => {
  process.env.FAKE_PASEO_CLIENT_FAIL = '1';
  try {
    const paseo = new Paseo({ url: 'ws://127.0.0.1:1/ws' });
    paseo.mode = 'mcp';
    paseo.connected = true;
    const statusEvents = [];
    paseo.on('status', (ok) => statusEvents.push(ok));
    await paseo.connectDaemon({ subscribe: false });
    assert.equal(paseo.daemonOk, false);
    assert.match(paseo.lastError || '', /fake daemon refused/, 'the optional helper\'s real error must be recorded, not silently dropped');
  } finally {
    delete process.env.FAKE_PASEO_CLIENT_FAIL;
  }
});
