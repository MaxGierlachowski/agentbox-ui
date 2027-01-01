// The Proton Pass plugin's agent door (ADR 0058): what each vault tool allows (writing, reading and running
// switches, reasons, the browser lock), the loopback listener's refusals (token, origin, proxies, host, routes), the
// run wrapper's masking, the activity log (never a value), the pinned download (bad hash: nothing installed) and the
// owner gate in the plugin core. The vault is the real one over the fake pass-cli.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Vault } from '../plugins/proton-pass/host/vault.mjs';
import { Activity } from '../plugins/proton-pass/host/activity.mjs';
import { createTools, needReason } from '../plugins/proton-pass/host/tools.mjs';
import { startToolServer, callTool, readTools, TOOLS_FILE, TOKEN_FILE } from '../plugins/proton-pass/host/tool-server.mjs';
import { masker, parseArgs, MASK } from '../plugins/proton-pass/host/run.mjs';
import { installCli, cliState, pinnedFile, PINNED } from '../plugins/proton-pass/host/install.mjs';
import { createPassServer, TOOLS } from '../plugins/proton-pass/host/mcp.mjs';
import { createPluginCore, validateManifest } from '../src/plugins/core.mjs';
import { FAKE_CLI, MARKER, TOKEN_A, TOKEN_AGENT, passWorld, allText } from './helpers/pass-world.mjs';

const HOST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'proton-pass');
const worlds = [];
after(() => { for (const w of worlds) w.cleanup(); });

function rig({ conf: c = {}, lock = false, token = TOKEN_A, world = {}, vault: vo = {} } = {}) {
  const w = passWorld(world);
  worlds.push(w);
  const logs = [];
  const vault = new Vault({ dataDir: w.dataDir, bin: () => FAKE_CLI, token: () => token, log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) }, ...vo });
  const activity = new Activity(path.join(w.dataDir, 'activity.json'));
  const conf = { allowWrite: true, allowRead: false, allowRun: true, cdpUrl: '', ...c };
  const lockFile = path.join(w.dataDir, 'browser.lock');
  if (lock) fs.writeFileSync(lockFile, '');
  const tools = createTools({ vault, activity, conf, toolsFile: path.join(w.dataDir, TOOLS_FILE), lockFile, fetchImpl: async () => { throw Object.assign(new Error('no browser in this test'), { cause: { code: 'ECONNREFUSED' } }); } });
  return { w, vault, activity, conf, tools, logs, lockFile, call: (tool, body = {}) => tools.handle(tool, body, 'hermes:default') };
}

describe('vault tools: search in a large vault (agent token)', () => {
  // An agent token lists titles only; past the detail limit (300, here 2) logins are searched by title only.
  const items = {
    s1: [
      { id: 'i1', title: 'Example', username: 'max', password: MARKER, urls: ['https://example.com'] },
      { id: 'i2', title: 'Local app', username: 'dev', password: `${MARKER}-2`, urls: ['http://127.0.0.1'] },
      { id: 'i3', title: 'Billing portal', username: 'ops', password: `${MARKER}-3`, urls: ['https://pay.northwind.example'] },
      { id: 'i4', title: 'Wiki', username: 'docs', password: `${MARKER}-4`, urls: ['https://wiki.northwind.example'] },
    ],
    s2: [],
  };

  test('logins past the limit are still found by title, and the answer says what was not searched', async () => {
    const r = rig({ token: TOKEN_AGENT, world: { items }, vault: { detailLimit: 2 } });
    const byTitle = await r.call('search', { query: 'billing' });
    assert.deepEqual(byTitle.items.map((x) => x.id), ['s1/i3']);
    const bySite = await r.call('search', { query: 'pay.northwind.example' });
    assert.equal(bySite.total, 0);
    assert.deepEqual(bySite.incomplete, { titleOnly: 2, vaults: ['Agents'] });
    assert.match(bySite.warning, /searched by title only.*"Not found" may be wrong.*ask the user before you create/);
    assert.ok(!JSON.stringify([byTitle, bySite]).includes(MARKER));
    // Only the first two items were looked at one by one.
    assert.equal(r.w.calls().filter((c) => c.argv[0] === 'item' && c.argv[1] === 'view').length, 2);
  });

  test('under the limit, or with a plain token that lists everything, there is no warning', async () => {
    for (const r of [rig({ token: TOKEN_AGENT, world: { items } }), rig({ world: { items }, vault: { detailLimit: 2 } })]) {
      const found = await r.call('search', { query: 'pay.northwind.example' });
      assert.deepEqual(found.items.map((x) => x.id), ['s1/i3']);
      assert.equal(found.warning, undefined);
      assert.equal(found.incomplete, undefined);
    }
  });
});

describe('vault tools: switches, reasons, the lock', () => {
  test('status lists vaults with role and the run command; search never returns a secret', async () => {
    const r = rig();
    const s = await r.call('status');
    assert.equal(s.connected, true);
    assert.deepEqual(s.vaults, [{ name: 'Agents', role: 'editor', canWrite: true }, { name: 'Shared', role: 'viewer', canWrite: false }]);
    assert.match(s.runCommand, /^AGENTBOX_PASS_TOOLS='.*tools\.json' '.*node.*' '.*run\.mjs'$/);
    const found = await r.call('search', { query: 'example' });
    assert.deepEqual(found.items.map((x) => x.id).sort(), ['s1/i1', 's2/i3']);
    assert.ok(!JSON.stringify(found).includes(MARKER));
  });

  test('writing switched off: create and update are refused before the vault is touched', async () => {
    const r = rig({ conf: { allowWrite: false } });
    await assert.rejects(r.call('create', { vault: 'Agents', title: 'x', urls: ['https://x.example.com'], reason: 'sign up' }), (e) => e.code === 'write_off');
    await assert.rejects(r.call('update', { item_id: 's1/i1', generate_password: true, reason: 'rotate' }), (e) => e.code === 'write_off');
    assert.equal(r.w.calls().length, 0);
    assert.deepEqual((await r.call('status')).vaults.map((v) => v.canWrite), [false, false]);
  });

  test('every secret-touching tool needs a reason', async () => {
    const r = rig({ conf: { allowRead: true } });
    for (const [tool, body] of [['create', { vault: 'Agents', title: 'x', urls: ['https://x.example.com'] }], ['update', { item_id: 's1/i1', title: 'y' }], ['fill', { item_id: 's1/i1' }], ['fill_totp', { item_id: 's1/i1' }], ['reveal', { item_id: 's1/i1', field: 'password' }], ['resolve', { refs: ['pass://Agents/Example/password'] }]]) {
      await assert.rejects(r.call(tool, body), (e) => e.code === 'reason', tool);
      await assert.rejects(r.call(tool, { ...body, reason: ' a ' }), (e) => e.code === 'reason', tool);
    }
    assert.throws(() => needReason('x'.repeat(301)), /longer than 300/);
    assert.equal(r.w.calls().length, 0);
  });

  test('create needs a website; update cannot change websites (no redirecting a login to another site)', async () => {
    const r = rig();
    await assert.rejects(r.call('create', { vault: 'Agents', title: 'x', urls: [], reason: 'sign up' }), /site's address/);
    await assert.rejects(r.call('create', { vault: 'Agents', title: 'x', urls: ['http://evil.example.com'], reason: 'sign up' }), /site's address/);
    await assert.rejects(r.call('update', { item_id: 's1/i1', urls: ['https://evil.example.com'], reason: 'move it' }), /Websites cannot be changed/);
    const ok = await r.call('create', { vault: 'Agents', title: 'New', urls: ['https://new.example.com'], username: 'me', reason: 'sign up for the tool' });
    assert.match(ok.item_id, /^s1\//);
    assert.match(ok.password, /generated \(not shown\)/);
  });

  test('update with a generated password: nothing of it in the answer, and no promise that the old one is kept', async () => {
    const r = rig();
    const res = await r.call('update', { item_id: 's1/i1', generate_password: true, reason: 'rotate the password' });
    assert.deepEqual(res.changed, ['password']);
    const now = r.w.get().items.s1[0].password;
    assert.notEqual(now, MARKER);
    assert.ok(!JSON.stringify(res).includes(now));
    assert.deepEqual(r.w.get().items.s1[0].history, [{ field: 'password', old: MARKER }]);
    assert.doesNotMatch(res.password, /history/);
    assert.match(res.previous, /may keep.*not verified.*do not rely/);
  });

  test('read-only vault: a clear refusal', async () => {
    const r = rig();
    await assert.rejects(r.call('update', { item_id: 's2/i3', title: 'x', reason: 'rename it' }), (e) => e.code === 'read_only' && /Editor/.test(e.message));
  });

  test('reading switched off: reveal refuses (and the MCP server does not even list it)', async () => {
    const r = rig();
    await assert.rejects(r.call('reveal', { item_id: 's1/i1', field: 'password', reason: 'need it' }), (e) => e.code === 'read_off');
    assert.equal(r.w.calls().length, 0);
    const list = async (read) => {
      const server = createPassServer({ call: async (tool) => (tool === 'flags' ? { read } : {}) });
      const h = server._requestHandlers.get('tools/list');
      const res = await h({ method: 'tools/list', params: {} }, {});
      server.onclose?.();
      return res.tools.map((t) => t.name);
    };
    assert.ok(!(await list(false)).includes('pass_reveal'));
    assert.ok((await list(true)).includes('pass_reveal'));
    assert.ok(!TOOLS.some((t) => /delete|trash/.test(t.name)), 'no delete tool');
    r.conf.allowRead = true;
    const v = await r.call('reveal', { item_id: 's1/i1', field: 'password', reason: 'the user asked for it' });
    assert.equal(v.value, MARKER);
  });

  test('running commands switched off: resolve refuses; on: values only for the wrapper', async () => {
    const r = rig({ conf: { allowRun: false } });
    await assert.rejects(r.call('resolve', { refs: ['pass://Agents/Example/password'], reason: 'deploy' }), (e) => e.code === 'run_off');
    assert.equal((await r.call('status')).runCommand, undefined);
    r.conf.allowRun = true;
    const res = await r.call('resolve', { refs: ['pass://Agents/Example/password'], reason: 'deploy', command: 'npm' });
    assert.equal(res.values['pass://Agents/Example/password'], MARKER);
  });

  test('browser lock: fill and fill_totp refuse before the vault is asked', async () => {
    const r = rig({ lock: true });
    await assert.rejects(r.call('fill', { item_id: 's1/i1', reason: 'sign in' }), (e) => e.status === 423 && /person is using/.test(e.message));
    await assert.rejects(r.call('fill_totp', { item_id: 's1/i1', reason: 'second step' }), (e) => e.status === 423);
    assert.ok(!r.w.calls().some((c) => c.argv[1] === 'view' || c.argv[1] === 'totp'));
  });

  test('a CDP address off this machine is refused', async () => {
    const r = rig({ conf: { cdpUrl: 'http://10.0.0.2:9222' } });
    await assert.rejects(r.call('tabs'), /http on this machine/);
    r.conf.cdpUrl = 'https://127.0.0.1:9333';
    await assert.rejects(r.call('tabs'), /http on this machine/);
  });

  test('the activity log: who, what, which item, the reason; never a value', async () => {
    const r = rig({ conf: { allowRead: true } });
    await r.call('search', { query: 'ex' });
    await r.call('reveal', { item_id: 's1/i1', field: 'password', reason: 'the user asked' });
    await r.call('resolve', { refs: ['pass://Agents/Example/password'], reason: 'deploy', command: 'npm' });
    await r.call('update', { item_id: 's1/i1', password: `${MARKER}-new`, reason: 'store the new one' });
    await assert.rejects(r.call('fill', { item_id: 's1/i1', reason: 'sign in' }));
    const all = r.activity.recent(20);
    assert.deepEqual(all.map((e) => e.action), ['fill', 'update', 'resolve', 'reveal', 'search']);
    assert.ok(all.every((e) => e.client === 'hermes:default'));
    assert.equal(all[3].item, 'Example');
    assert.equal(all[3].reason, 'the user asked');
    assert.equal(all[0].ok, false);
    const file = fs.readFileSync(path.join(r.w.dataDir, 'activity.json'), 'utf8');
    assert.ok(!file.includes(MARKER));
    assert.equal(fs.statSync(path.join(r.w.dataDir, 'activity.json')).mode & 0o777, 0o600);
    assert.ok(r.logs.every((l) => !l.includes(MARKER)), r.logs.join('\n'));
  });
});

describe('the loopback listener', () => {
  const req = (url, { method = 'POST', headers = {}, body = '{}' } = {}) => new Promise((resolve, reject) => {
    const u = new URL(url);
    const r = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    r.on('error', reject);
    r.end(body);
  });

  test('only its own token, only POST /v1/<tool>, no web pages, proxies or other hosts', async () => {
    const w = passWorld();
    worlds.push(w);
    const seen = [];
    const srv = await startToolServer({ dataDir: w.dataDir, handle: async (tool, body, client) => { seen.push([tool, client]); return { ok: true, tool }; } });
    try {
      const { token } = readTools(path.join(w.dataDir, TOOLS_FILE));
      assert.equal(fs.statSync(path.join(w.dataDir, TOKEN_FILE)).mode & 0o777, 0o600);
      assert.ok(!fs.readFileSync(path.join(w.dataDir, TOOLS_FILE), 'utf8').includes(token), 'tools.json names the token file, not the token');
      const auth = { authorization: `Bearer ${token}` };
      assert.equal((await req(`${srv.url}/v1/status`, { headers: { ...auth, 'x-agentbox-pass-client': 'hermes:work' } })).status, 200);
      assert.deepEqual(seen.at(-1), ['status', 'hermes:work']);
      assert.equal((await req(`${srv.url}/v1/status`)).status, 401, 'no token');
      assert.equal((await req(`${srv.url}/v1/status`, { headers: { authorization: 'Bearer board-token-or-mcp-token' } })).status, 401, 'another token');
      assert.equal((await req(`${srv.url}/v1/status`, { headers: { ...auth, origin: 'https://evil.example.com' } })).status, 403, 'a web page');
      assert.equal((await req(`${srv.url}/v1/status`, { headers: { ...auth, 'x-forwarded-for': '1.2.3.4' } })).status, 403, 'through a proxy');
      assert.equal((await req(`${srv.url}/v1/status`, { headers: { ...auth, host: 'evil.example.com' } })).status, 403, 'DNS rebinding');
      assert.equal((await req(`${srv.url}/v1/status`, { method: 'GET', headers: auth, body: '' })).status, 404);
      assert.equal((await req(`${srv.url}/api/board`, { headers: auth })).status, 404);
      assert.equal((await req(`${srv.url}/v1/status`, { headers: { ...auth, 'content-type': 'text/plain' } })).status, 415);
      assert.equal((await req(`${srv.url}/v1/status`, { headers: auth, body: 'x'.repeat(70 * 1024) })).status, 413);
      assert.equal((await req(`${srv.url}/v1/status`, { headers: auth, body: '[1]' })).status, 400);
      // callTool (mcp.mjs / run.mjs) reads tools.json and the token file on every call
      assert.deepEqual(await callTool(path.join(w.dataDir, TOOLS_FILE), 'search', {}, { client: 'claude:work' }), { ok: true, tool: 'search' });
    } finally { await srv.close(); }
    assert.ok(!fs.existsSync(path.join(w.dataDir, TOOLS_FILE)), 'closed: tools.json removed');
    await assert.rejects(callTool(path.join(w.dataDir, TOOLS_FILE), 'status', {}), /plugin is off/);
  });
});

describe('run wrapper', () => {
  test('masks values across chunk boundaries and never cuts a mask', () => {
    let out = '';
    const m = masker(['hunter22', 'abc'], (s) => { out += s; });
    for (const ch of 'pw=hunt'.split('')) m.push(ch);
    m.push('er22; x=abc; done');
    m.end();
    assert.equal(out, `pw=${MASK}; x=${MASK}; done`);
    assert.deepEqual(parseArgs(['--reason', 'r', '--env', 'A=pass://v/i/password', '--', 'echo', 'x']), { vars: [{ name: 'A', ref: 'pass://v/i/password' }], reason: 'r', command: ['echo', 'x'] });
    assert.throws(() => parseArgs(['--env', 'bad name=x', '--', 'x']), /NAME=pass/);
  });

  test('end to end: the value reaches the command\'s environment only, the output is masked', async () => {
    const r = rig();
    const srv = await startToolServer({ dataDir: r.w.dataDir, handle: r.tools.handle });
    try {
      const code = 'console.log("pw:", process.env.PW); console.log("argv:", process.argv.slice(1).join(" ")); console.log("len:", process.env.PW.length)';
      const child = spawn(process.execPath, [path.join(HOST, 'host', 'run.mjs'), '--reason', 'deploy the site', '--env', 'PW=pass://Agents/Example/password', '--', process.execPath, '-e', code], { env: { ...process.env, AGENTBOX_PASS_TOOLS: path.join(r.w.dataDir, TOOLS_FILE), AGENTBOX_PASS_CLIENT: 'claude:work' } });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      const exit = await new Promise((res) => child.on('close', res));
      assert.equal(exit, 0, out);
      assert.match(out, /pw: \*{8}/);
      assert.match(out, new RegExp(`len: ${MARKER.length}`));
      assert.ok(!out.includes(MARKER));
      const e = r.activity.recent(1)[0];
      assert.deepEqual([e.action, e.client, e.item, e.command], ['resolve', 'claude:work', 'Example', 'node']);
    } finally { await srv.close(); }
  });
});

describe('pass-cli download', () => {
  const serve = (bytes) => new Promise((resolve) => {
    const s = http.createServer((q, res) => { res.writeHead(200); res.end(bytes); });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });

  test('a bad hash installs nothing; the right one installs 0700', async () => {
    const w = passWorld();
    worlds.push(w);
    const bytes = Buffer.from('#!/bin/sh\necho pass-cli\n');
    const s = await serve(bytes);
    const url = `http://127.0.0.1:${s.address().port}/pass-cli`;
    try {
      const key = `${process.platform}-${process.arch}`;
      await assert.rejects(installCli({ dataDir: w.dataDir, files: { [key]: { url, sha256: 'f'.repeat(64) } } }), (e) => /does not match the pinned SHA-256/.test(e.message) && e.status === 502);
      assert.ok(!fs.existsSync(pinnedFile(w.dataDir)));
      assert.deepEqual(fs.readdirSync(path.join(w.dataDir, 'bin')), [], 'no partial download left');
      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      const r = await installCli({ dataDir: w.dataDir, files: { [key]: { url, sha256: sha } } });
      assert.equal(r.sha256, sha);
      assert.equal(fs.statSync(pinnedFile(w.dataDir)).mode & 0o777, 0o700);
      // cliState checks the file against the hash pinned in code: this test file is not pass-cli, so it is refused.
      const st = cliState({ dataDir: w.dataDir });
      assert.equal(st.ok, false);
      assert.match(st.error || 'no build', /pinned hash|no pass-cli build/);
    } finally { s.close(); }
    assert.equal(PINNED.version, '2.8.2');
    for (const f of Object.values(PINNED.files)) { assert.match(f.url, /^https:\/\/proton\.me\/download\/pass-cli\/2\.8\.2\//); assert.match(f.sha256, /^[0-9a-f]{64}$/); }
  });

  test('a configured path is used as it is; a missing one is a clear error', () => {
    assert.deepEqual(cliState({ dataDir: '/nonexistent', cliPath: FAKE_CLI }), { ok: true, path: FAKE_CLI, pinned: false });
    assert.match(cliState({ dataDir: '/nonexistent', cliPath: '/nope/pass-cli' }).error, /not an executable/);
  });
});

describe('owner only (plugin core)', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(HOST, 'plugin.json'), 'utf8'));

  test('the manifest is valid for a bundled plugin, and ownerOnly is not for installed ones', () => {
    assert.deepEqual(validateManifest(manifest, 'proton-pass', { privileged: true }), []);
    assert.match(validateManifest(manifest, 'proton-pass').join('; '), /ownerOnly is a boolean, only for bundled plugins/);
  });

  test('a colleague (or a tool) cannot connect it, change it, run its checks or switch it on; switching off stays open', async () => {
    const secrets = {};
    const config = { plugins: { 'proton-pass': { enabled: false, granted: [], hosts: {}, settings: {} } } };
    const core = createPluginCore({
      plugins: [{ manifest, definition: { start: async () => {} }, source: 'bundled' }],
      deps: {
        config: { load: () => config, save: () => {} },
        secrets: { get: (id, k) => secrets[k] || null, has: (id, k) => !!secrets[k], set: (id, k, v) => { if (v == null) delete secrets[k]; else secrets[k] = v; } },
        storage: () => ({ get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] }),
        broadcast: () => {}, inbox: () => null, push: () => null, audit: () => {}, log: () => {},
        hermes: { connected: () => true, call: async () => ({}) },
        hash: (s) => crypto.createHash('sha256').update(s).digest('hex'), token: () => crypto.randomBytes(8).toString('hex'),
        chats: { load: () => ({}), save: () => {} },
      },
    });
    const put = (body, owner) => core.handle('PUT', '/api/plugins/proton-pass', body, { actor: owner ? 'owner' : 'colleague', owner });
    for (const body of [{ secrets: { token: TOKEN_A } }, { settings: { allowRead: true } }, { enabled: true, consent: manifest.capabilities }, { enabled: false, settings: { codingAgents: true } }]) {
      const r = await put(body, false);
      assert.equal(r.status, 409, JSON.stringify(body));
      assert.equal(r.body.code, 'owner_only');
    }
    assert.deepEqual(secrets, {}, 'no token was stored');
    assert.equal(config.plugins['proton-pass'].enabled, false);
    for (const p of ['/api/plugins/proton-pass/checks/cli/install', '/api/plugins/proton-pass/reload']) {
      const r = await core.handle('POST', p, {}, { actor: 'colleague', owner: false });
      assert.notEqual(r.status, 200, p);
    }
    assert.equal((await core.handle('POST', '/api/plugins/proton-pass/reload', {}, { actor: 'colleague', owner: false })).body.code, 'owner_only');
    await assert.rejects(core.reload('proton-pass', 'tool'), /only the owner/, 'the exported reload is not the owner by default');
    const off = await put({ enabled: false }, false);
    assert.equal(off.status, 200);
    assert.equal(off.body.ownerOnly, true);
    const on = await put({ enabled: true, consent: manifest.capabilities, secrets: { token: TOKEN_A } }, true);
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.equal(on.body.enabled, true);
    assert.equal(secrets.token, TOKEN_A);
  });
});

describe('the marker never shows', () => {
  test('nothing in the data dir but the fake servers and the session holds a value', async () => {
    const r = rig({ conf: { allowRead: false } });
    await r.call('status');
    await r.call('search', {});
    await r.call('create', { vault: 'Agents', title: 'M', urls: ['https://m.example.com'], password: `${MARKER}-given`, reason: 'store it' });
    await r.call('update', { item_id: 's1/i1', password: `${MARKER}-upd`, reason: 'store it' });
    await assert.rejects(r.call('update', { item_id: 's1/i1', title: `${MARKER}`.repeat(1), reason: 'x'.repeat(2) }));
    await assert.rejects(r.call('reveal', { item_id: 's1/i1', field: 'password', reason: 'need it' }));
    const files = allText(r.w.dataDir, ['fake-server.json', 'fake-calls.jsonl', 'session.json']);
    for (const [f, text] of files) assert.ok(!text.includes(MARKER), `${f} holds the marker`);
    assert.ok(r.logs.every((l) => !l.includes(MARKER)));
  });
});
