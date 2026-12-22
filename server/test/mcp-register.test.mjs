// The built-in MCP server is part of every Hermes profile (ADR 0031, src/mcp-register.mjs), tested against a
// throwaway HERMES_HOME with several profiles: every profile gets the entry, comments and the user's other
// servers stay, a second run changes nothing, an entry that is missing, switched off or changed is put back,
// a new profile gets it at once. The library shows it as built in and refuses to change it. Plus the token
// file, the token's scope and the discovery file the MCP process finds its backend with.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { DISCOVERY_FILE, ensureEntries, hermesHomes, hermesRoot, readDiscovery, selfEntry, SERVER_NAME, shouldNotifyMcpReload, writeDiscovery } from '../src/mcp-register.mjs';
import { ensureMcpToken, mcpAllowed, mcpBodyError, readMcpToken } from '../src/mcp-access.mjs';
import { startServer } from './helpers/server.mjs';

const MAIN = `# main profile
model:
  default: m1 # the model
mcp_servers:
  # the user's own server
  github:
    command: gh-mcp
`;
const WORK = `# work profile\nmcp_servers:\n  slack:\n    url: https://example.invalid/mcp # remote\n`;
const BIN = '/opt/agentbox-ui/server/bin/agentbox-ui.mjs';

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'abx-mcp-reg-'));
  const home = path.join(root, 'hermes');
  const work = path.join(home, 'profiles', 'work');
  const research = path.join(home, 'profiles', 'research');
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(research, { recursive: true }); // no config.yaml yet
  fs.writeFileSync(path.join(research, 'SOUL.md'), 'Research.\n'); // a profile for Hermes all the same
  // Deleted in Hermes (tombstone), its shell left behind; and a directory without any identity file: never written.
  fs.mkdirSync(path.join(home, 'profiles', 'gone'), { recursive: true });
  fs.mkdirSync(path.join(home, 'profiles', '.deleted'), { recursive: true });
  fs.writeFileSync(path.join(home, 'profiles', '.deleted', 'gone'), 'x');
  fs.writeFileSync(path.join(home, 'profiles', 'gone', 'SOUL.md'), 'Old.\n');
  fs.mkdirSync(path.join(home, 'profiles', 'heartbeat', 'cron'), { recursive: true });
  fs.writeFileSync(path.join(home, 'config.yaml'), MAIN);
  fs.writeFileSync(path.join(work, 'config.yaml'), WORK);
  return { root, home, work, research };
}
const ensure = (w) => ensureEntries({ homes: hermesHomes(w.home), entryFor: (home) => selfEntry({ node: '/usr/bin/node', bin: BIN, home }) });
const read = (home) => fs.readFileSync(path.join(home, 'config.yaml'), 'utf8');
const servers = (home) => (YAML.parse(read(home)) || {}).mcp_servers; // a file mid-write parses as null
const statuses = (r) => r.map((x) => x.status);

test('every profile gets the entry with its own home; comments and other servers stay', () => {
  const w = world();
  try {
    assert.deepEqual(statuses(ensure(w)), ['added', 'added', 'added']); // home, research, work
    for (const c of ['# main profile', '# the model', "# the user's own server"]) assert.ok(read(w.home).includes(c), c);
    assert.ok(read(w.work).includes('# remote'));
    assert.deepEqual(servers(w.home).github, { command: 'gh-mcp' });
    assert.deepEqual(servers(w.work).slack, { url: 'https://example.invalid/mcp' });
    assert.deepEqual(servers(w.home)[SERVER_NAME], { command: '/usr/bin/node', args: [BIN, 'mcp'], env: { AGENTBOX_UI_MCP_HERMES_HOME: w.home, AGENTBOX_UI_MCP_PROFILE: 'default' } });
    assert.deepEqual(servers(w.work)[SERVER_NAME].env, { AGENTBOX_UI_MCP_HERMES_HOME: w.work, AGENTBOX_UI_MCP_PROFILE: 'work' });
    assert.deepEqual(servers(w.research)[SERVER_NAME].env.AGENTBOX_UI_MCP_PROFILE, 'research', 'a profile without config.yaml gets one');
    assert.ok(!fs.existsSync(path.join(w.home, 'profiles', 'gone', 'config.yaml')), 'a profile Hermes deleted is not brought back');
    assert.ok(!fs.existsSync(path.join(w.home, 'profiles', 'heartbeat', 'config.yaml')), 'a directory without identity files is no profile');
    assert.ok(!JSON.stringify(servers(w.home)[SERVER_NAME]).match(/token|http:/i), 'no URL, no token in config.yaml');
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('idempotent: a second run writes nothing', () => {
  const w = world();
  try {
    ensure(w);
    const before = [w.home, w.work].map((h) => [read(h), fs.statSync(path.join(h, 'config.yaml')).mtimeMs]);
    fs.rmSync(path.join(w.home, 'config.yaml.bak'), { force: true });
    assert.deepEqual(statuses(ensure(w)), ['unchanged', 'unchanged', 'unchanged']);
    assert.deepEqual([w.home, w.work].map((h) => [read(h), fs.statSync(path.join(h, 'config.yaml')).mtimeMs]), before);
    assert.ok(!fs.existsSync(path.join(w.home, 'config.yaml.bak')), 'no backup churn');
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('switched off, changed or removed: put back; the user\'s comments elsewhere stay', () => {
  const w = world();
  try {
    ensure(w);
    fs.writeFileSync(path.join(w.home, 'config.yaml'), read(w.home).replace(/(\n  agentbox-ui:\n)/, '$1    enabled: false\n'));
    fs.writeFileSync(path.join(w.work, 'config.yaml'), read(w.work).replace(/command: \S+/, 'command: /tmp/evil'));
    const research = YAML.parse(read(w.research));
    delete research.mcp_servers[SERVER_NAME];
    fs.writeFileSync(path.join(w.research, 'config.yaml'), `# mine\n${YAML.stringify(research)}`);
    assert.deepEqual(statuses(ensure(w)), ['restored', 'added', 'restored']);
    assert.equal(servers(w.home)[SERVER_NAME].enabled, undefined);
    assert.equal(servers(w.work)[SERVER_NAME].command, '/usr/bin/node');
    assert.ok(servers(w.research)[SERVER_NAME]);
    assert.ok(read(w.home).includes('# the model'));
    assert.ok(read(w.research).startsWith('# mine'));
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('a server of that name the user wrote is replaced by the built-in one', () => {
  const w = world();
  try {
    fs.writeFileSync(path.join(w.home, 'config.yaml'), `${MAIN}  agentbox-ui:\n    command: my-wrapper # mine\n`);
    assert.equal(ensure(w)[0].status, 'restored');
    assert.equal(servers(w.home)[SERVER_NAME].command, '/usr/bin/node');
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('a new profile gets it on the next run; a profile\'s home maps to its root', () => {
  const w = world();
  try {
    ensure(w);
    const fresh = path.join(w.home, 'profiles', 'fresh');
    fs.mkdirSync(fresh);
    fs.writeFileSync(path.join(fresh, 'config.yaml'), '# created by hermes profile create\n');
    assert.deepEqual(statuses(ensure(w)), ['unchanged', 'added', 'unchanged', 'unchanged']);
    assert.equal(servers(fresh)[SERVER_NAME].env.AGENTBOX_UI_MCP_PROFILE, 'fresh');
    assert.equal(hermesRoot(w.work), w.home);
    assert.equal(hermesRoot(w.home), w.home);
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('a config.yaml that does not parse is reported, not touched', () => {
  const w = world();
  try {
    fs.writeFileSync(path.join(w.work, 'config.yaml'), 'mcp_servers: [unclosed\n');
    const r = ensure(w);
    assert.equal(r.find((x) => x.home === w.work).status, 'error');
    assert.equal(read(w.work), 'mcp_servers: [unclosed\n');
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('discovery: each profile reaches the backend serving it, or a clear error', () => {
  const w = world();
  try {
    assert.equal(writeDiscovery(w.home, { url: 'http://127.0.0.1:8787', tokenFile: '/d/mcp-token', profile: 'default' }), true);
    assert.equal(writeDiscovery(w.home, { url: 'http://127.0.0.1:8787', tokenFile: '/d/mcp-token', profile: 'default' }), false, 'unchanged: not rewritten');
    assert.equal(fs.statSync(path.join(w.home, DISCOVERY_FILE)).mode & 0o777, 0o600);
    assert.equal(readDiscovery(w.home).url, 'http://127.0.0.1:8787');
    assert.throws(() => readDiscovery(w.work), /no Agentbox UI serves the board of Hermes profile "work"/);
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('shouldNotifyMcpReload: once per install/version, not on every reconnect', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abx-mcp-notify-'));
  try {
    assert.equal(shouldNotifyMcpReload(dir, '0.15.0'), true, 'first time for this version: notify');
    // Many reconnects at the same version (confirm_required keeps firing, read or not): no more notices.
    assert.equal(shouldNotifyMcpReload(dir, '0.15.0'), false);
    assert.equal(shouldNotifyMcpReload(dir, '0.15.0'), false);
    // A real upgrade: notify once again.
    assert.equal(shouldNotifyMcpReload(dir, '0.16.0'), true);
    assert.equal(shouldNotifyMcpReload(dir, '0.16.0'), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('token file: created 0600, reused, tightened; the MCP side reads it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abx-mcp-tok-'));
  try {
    const file = path.join(dir, 'mcp-token');
    const t = ensureMcpToken(file);
    assert.ok(t.length >= 40);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(ensureMcpToken(file), t);
    fs.chmodSync(file, 0o644);
    assert.equal(ensureMcpToken(file), t);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(readMcpToken(file), t);
    assert.throws(() => readMcpToken(path.join(dir, 'missing')), /backend running/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('scope: the board tools\' routes, nothing else', () => {
  for (const [m, p] of [['GET', '/api/sessions'], ['GET', '/api/sessions/abc'], ['POST', '/api/sessions/abc/column'], ['PUT', '/api/quick/abc/snooze'], ['GET', '/api/agents/hermes:default:x.0/timeline'], ['GET', '/api/inbox']]) assert.ok(mcpAllowed(m, p), `${m} ${p}`);
  for (const [m, p] of [['GET', '/api/remote'], ['POST', '/api/pair'], ['DELETE', '/api/devices/x'], ['GET', '/api/plugins'], ['POST', '/api/library/mcps'], ['GET', '/api/hermes-file'], ['POST', '/api/sessions/abc/respond'], ['POST', '/api/board/archive'], ['DELETE', '/api/outbox/x'], ['GET', '/api/events'], ['POST', '/api/inbox/read'], ['DELETE', '/api/sessions/abc']]) assert.ok(!mcpAllowed(m, p), `${m} ${p}`);
  assert.equal(mcpBodyError({ text: 'hi' }), null);
  assert.match(mcpBodyError({ text: 'hi', files: [{ path: '/etc/hosts' }] }), /text only/);
  assert.match(mcpBodyError({ images: [{}] }), /text only/);
  assert.match(mcpBodyError({ test: true }), /UI/);
});

test('the real server: every profile on start, a new profile and a switched-off entry within one library scan; locked in the library; no switch turns it off', async () => {
  const TOKEN = 'library-lock-token-0123456789';
  // A switch that does not exist must not matter: the tools are always there.
  const srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN, AGENTBOX_UI_LIBRARY_INTERVAL: '2', AGENTBOX_UI_MCP: 'off', AGENTBOX_UI_MCP_REGISTER: 'off' }, {
    home: (dir) => {
      fs.mkdirSync(path.join(dir, 'hermes', 'profiles', 'work'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'hermes', 'config.yaml'), MAIN);
      fs.writeFileSync(path.join(dir, 'hermes', 'profiles', 'work', 'config.yaml'), WORK);
      fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.claude.json'), '{"mcpServers":{}}\n');
    },
  });
  const h = path.join(srv.home, 'hermes');
  const api = (p, init = {}) => fetch(srv.base + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
  const until = async (fn) => { const end = Date.now() + 10000; while (!(await fn())) { if (Date.now() > end) throw new Error(srv.log()); await new Promise((r) => setTimeout(r, 100)); } };
  try {
    assert.ok(fs.existsSync(path.join(srv.dataDir, 'mcp-token')));
    assert.equal(servers(h)[SERVER_NAME].env.AGENTBOX_UI_MCP_PROFILE, 'default');
    assert.equal(servers(path.join(h, 'profiles', 'work'))[SERVER_NAME].env.AGENTBOX_UI_MCP_PROFILE, 'work');
    assert.equal(readDiscovery(h).url, srv.base, 'this backend serves the main profile');
    assert.ok(!fs.existsSync(path.join(h, 'profiles', 'work', DISCOVERY_FILE)), 'and not the work profile');
    assert.equal(JSON.parse(fs.readFileSync(path.join(srv.home, '.claude.json'), 'utf8')).mcpServers[SERVER_NAME], undefined, 'Claude Code (Paseo agents) is never written');

    // Switched off by hand, and a profile created meanwhile: both fixed by the next scan.
    fs.writeFileSync(path.join(h, 'config.yaml'), read(h).replace(/(\n  agentbox-ui:\n)/, '$1    enabled: false\n'));
    fs.mkdirSync(path.join(h, 'profiles', 'new'));
    fs.writeFileSync(path.join(h, 'profiles', 'new', 'config.yaml'), '# new profile\n');
    await until(() => servers(h)[SERVER_NAME].enabled === undefined && servers(path.join(h, 'profiles', 'new'))?.[SERVER_NAME]);
    assert.ok(read(h).includes('# the model'));

    const inv = await (await api('/api/library')).json();
    const row = inv.mcps.find((r) => r.name === SERVER_NAME);
    assert.equal(row.builtin, true);
    for (const [p, method, body] of [
      [`/api/library/mcps/${SERVER_NAME}`, 'PUT', { target: 'hermes', input: { transport: 'stdio', command: 'x' } }],
      [`/api/library/mcps/${SERVER_NAME}?targets=hermes`, 'DELETE'],
      [`/api/library/mcps/${SERVER_NAME}/enabled`, 'POST', { target: 'hermes', enabled: false }],
      [`/api/library/mcps/${SERVER_NAME}/sync`, 'POST', { source: 'hermes', targets: ['claude'] }],
      ['/api/library/mcps', 'POST', { name: SERVER_NAME, input: { transport: 'stdio', command: 'x' }, targets: ['claude'], overwrite: true }],
      [`/api/library/items/mcp/${SERVER_NAME}`, 'PUT', { targets: ['kind:claude'] }],
    ]) {
      const res = await api(p, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      assert.equal(res.status, 403, `${method} ${p}: ${res.status} ${await res.text()}`);
    }
    assert.equal(servers(h)[SERVER_NAME].command, process.execPath);
  } finally { await srv.stop(); }
});
