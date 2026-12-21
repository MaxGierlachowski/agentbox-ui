// pluginCheckRow (server/plugins/paseo/host/paseo-setup.mjs): one row of Settings' two Paseo-plugin checks
// (paseo-mcp / paseo-multi-account). A host can run the Paseo daemon under a
// different OS user than the UI process; reading our own default $PASEO_HOME then reports both
// plugins "not installed" even though they are installed and working under that other user. When the home
// is not ours (paseoHomeOwnership.sameUser === false) the row must fall back to proof of function already
// available without that file, and never claim "not installed" when we simply don't know.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASEO_PLUGINS, pluginCheckRow } from '../plugins/paseo/host/paseo-setup.mjs';

const mcp = PASEO_PLUGINS['paseo-mcp'];
const multi = PASEO_PLUGINS['paseo-multi-account'];
const sameUser = { reachable: true, sameUser: true, code: null };
const otherUser = { reachable: false, sameUser: false, code: 'EACCES' };

test('same user, plugin enabled: unchanged from today (ok, "loaded")', () => {
  const pp = { 'paseo-mcp': { installed: true, enabled: true, pluginsOn: true, discovery: null } };
  const row = pluginCheckRow('paseo-mcp', mcp, { ownership: sameUser, pp, cli: null });
  assert.equal(row.state, 'ok');
  assert.equal(row.detail, 'loaded');
});

test('same user, truly not installed: unchanged from today (paseo-mcp: error/"not installed")', () => {
  const pp = { 'paseo-mcp': { installed: false, enabled: false, pluginsOn: true, discovery: null } };
  const row = pluginCheckRow('paseo-mcp', mcp, { ownership: sameUser, pp, cli: null });
  assert.equal(row.state, 'error');
  assert.equal(row.detail, 'not installed');
});

test('another OS user, paseo-mcp proven by a live mcp-mode connection: ok, neutral wording (not "installed")', () => {
  const row = pluginCheckRow('paseo-mcp', mcp, { ownership: otherUser, mcpMode: 'mcp', mcpConnected: true });
  assert.equal(row.state, 'ok');
  assert.match(row.detail, /another OS user/);
  assert.doesNotMatch(row.detail, /not installed/);
});

test('another OS user, paseo-mcp not provably connected: neutral "unknown", never red "not installed"', () => {
  const row = pluginCheckRow('paseo-mcp', mcp, { ownership: otherUser, mcpMode: 'daemon', mcpConnected: true });
  assert.equal(row.state, 'warn');
  assert.match(row.detail, /unknown — daemon runs as another OS user/);
});

test('another OS user, multi-account proven by a readable account pool: ok, with the account count', () => {
  const row = pluginCheckRow('paseo-multi-account', multi, { ownership: otherUser, accountsPool: [{ id: 'a' }, { id: 'b' }] });
  assert.equal(row.state, 'ok');
  assert.match(row.detail, /2 accounts/);
  assert.match(row.detail, /another OS user/);
});

test('another OS user, multi-account pool unreadable (cmd not configured here): neutral "unknown"', () => {
  const row = pluginCheckRow('paseo-multi-account', multi, { ownership: otherUser, accountsPool: null });
  assert.equal(row.state, 'warn');
  assert.match(row.detail, /unknown — daemon runs as another OS user/);
});

test('ENOENT (genuinely nothing installed, our own user): same-user path, not the neutral one', () => {
  const enoent = { reachable: false, sameUser: true, code: 'ENOENT' };
  const pp = { 'paseo-mcp': { installed: false, enabled: false, pluginsOn: true, discovery: null } };
  const row = pluginCheckRow('paseo-mcp', mcp, { ownership: enoent, pp, cli: null });
  assert.equal(row.state, 'error');
  assert.equal(row.detail, 'not installed');
});

// ownership.sameUser alone is not enough to trust the file. On this host conf.paseoHome
// is our own default `~/.paseo`, which was simply never created (ENOENT, sameUser stays true) — the real
// PASEO_HOME lives elsewhere and we reach the daemon through a launcher. ENOENT must not be read as "not
// installed" when the live connection already proves the plugin works; it must still be "not installed" when
// there is no such proof (the genuine fresh-install case above).

test('ENOENT but paseo-mcp proven by a live mcp-mode connection: ok, neutral wording, never "not installed"', () => {
  const enoent = { reachable: false, sameUser: true, code: 'ENOENT' };
  const row = pluginCheckRow('paseo-mcp', mcp, { ownership: enoent, mcpMode: 'mcp', mcpConnected: true });
  assert.equal(row.state, 'ok');
  assert.match(row.detail, /connected/);
  assert.doesNotMatch(row.detail, /not installed/);
  assert.doesNotMatch(row.detail, /another OS user/); // we don't know it's another OS user, just that our home isn't the daemon's
});

test('ENOENT, paseo-mcp not provably connected (mode present but not connected): still "not installed"', () => {
  const enoent = { reachable: false, sameUser: true, code: 'ENOENT' };
  const pp = { 'paseo-mcp': { installed: false, enabled: false, pluginsOn: true, discovery: null } };
  const row = pluginCheckRow('paseo-mcp', mcp, { ownership: enoent, pp, mcpMode: 'daemon', mcpConnected: false, cli: null });
  assert.equal(row.state, 'error');
  assert.equal(row.detail, 'not installed');
});

test('ENOENT, multi-account proven by a readable account pool: ok, with the account count, neutral wording', () => {
  const enoent = { reachable: false, sameUser: true, code: 'ENOENT' };
  const row = pluginCheckRow('paseo-multi-account', multi, { ownership: enoent, accountsPool: [{ id: 'a' }] });
  assert.equal(row.state, 'ok');
  assert.match(row.detail, /1 account\b/);
  assert.doesNotMatch(row.detail, /another OS user/);
});

test('ENOENT, multi-account pool unreadable (no proof either way): file path, genuinely "not installed"', () => {
  const enoent = { reachable: false, sameUser: true, code: 'ENOENT' };
  const pp = { 'paseo-multi-account': { installed: false, enabled: false, pluginsOn: true, accounts: null } };
  const row = pluginCheckRow('paseo-multi-account', multi, { ownership: enoent, pp, accountsPool: null, cli: null });
  assert.equal(row.state, 'warn');
  assert.equal(row.detail, 'not installed');
});

// Right after a restart (or a failed refresh), Accounts#pool() has not answered yet (null) while the account
// CLI IS configured and will prove the plugin shortly. The ENOENT branch must not read that as "no proof
// possible" and fall to the file path ("not installed"); it must show a neutral "checking…" until the CLI
// answers.
test('ENOENT, multi-account pool pending (CLI configured, has not answered yet): neutral "checking…", never "not installed"', () => {
  const enoent = { reachable: false, sameUser: true, code: 'ENOENT' };
  const pp = { 'paseo-multi-account': { installed: false, enabled: false, pluginsOn: true, accounts: null } };
  const row = pluginCheckRow('paseo-multi-account', multi, { ownership: enoent, pp, accountsPool: null, accountsPending: true, cli: null });
  assert.equal(row.state, 'warn');
  assert.equal(row.detail, 'checking…');
  assert.doesNotMatch(row.detail, /not installed/);
});

test('foreign OS user, multi-account pool pending: neutral "checking…", not "unknown"', () => {
  const otherUser = { reachable: false, sameUser: false, code: 'EACCES' };
  const row = pluginCheckRow('paseo-multi-account', multi, { ownership: otherUser, accountsPool: null, accountsPending: true });
  assert.equal(row.state, 'warn');
  assert.equal(row.detail, 'checking…');
});

test('ENOENT, multi-account pending but pool already proven once (stale proof kept, never flips back to "not installed")', () => {
  const enoent = { reachable: false, sameUser: true, code: 'ENOENT' };
  // accountsPending is irrelevant once proven: the array itself is the proof, pending is about the "no data yet" case only.
  const row = pluginCheckRow('paseo-multi-account', multi, { ownership: enoent, accountsPool: [{ id: 'a' }, { id: 'b' }], accountsPending: false });
  assert.equal(row.state, 'ok');
  assert.match(row.detail, /2 accounts/);
});
