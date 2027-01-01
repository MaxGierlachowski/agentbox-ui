// The Proton Pass plugin in the real backend (ADR 0058), on a port of its own with throwaway homes and the fake
// pass-cli: the owner connects it, the default Hermes profile gets the MCP entry, an MCP client starts exactly that
// entry and uses the tools. The tool token works only at the plugin's loopback door, the board's and the MCP token
// do not work there, and the tool token opens nothing on the main port. At the end a marker password is searched
// for in every answer, the backend's output and the data dir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startServer } from './helpers/server.mjs';
import { FAKE_CLI, MARKER, TOKEN_A, fakeServer, allText } from './helpers/pass-world.mjs';

const TOKEN = 'board-token-for-the-proton-pass-test';
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
let srv; let hermes; let pluginDir;
const answers = [];

async function until(fn, what, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}:\n${srv.log().slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
const api = async (method, p, body, headers = auth) => {
  const res = await fetch(`${srv.base}${p}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  answers.push(text);
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data };
};

before(async () => {
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    home: (dir) => {
      hermes = path.join(dir, 'hermes');
      fs.mkdirSync(hermes, { recursive: true });
      fs.writeFileSync(path.join(hermes, 'config.yaml'), 'model: m\nmcp_servers:\n  mine:\n    command: my-mcp\n');
    },
    data: { 'plugins/proton-pass/fake-server.json': fakeServer() },
  });
  pluginDir = path.join(srv.dataDir, 'plugins', 'proton-pass');
});
after(async () => { await srv?.stop(); });

test('connect, use through MCP, the doors and the marker', async () => {
  const listed = await api('GET', '/api/plugins/proton-pass');
  assert.equal(listed.status, 200, JSON.stringify(listed.data));
  assert.equal(listed.data.ownerOnly, true);
  const on = await api('PUT', '/api/plugins/proton-pass', { enabled: true, consent: listed.data.manifest?.capabilities || ['host.hermes', 'host.library'], settings: { cliPath: FAKE_CLI }, secrets: { token: `PROTON_PASS_PERSONAL_ACCESS_TOKEN=${TOKEN_A}` } });
  assert.equal(on.status, 200, JSON.stringify(on.data));

  const toolsFile = path.join(pluginDir, 'tools.json');
  await until(() => fs.existsSync(toolsFile), 'tools.json');
  const entry = await until(() => { try { return YAML.parse(fs.readFileSync(path.join(hermes, 'config.yaml'), 'utf8'))?.mcp_servers?.['proton-pass']; } catch { return null; } }, 'the MCP entry');
  assert.equal(YAML.parse(fs.readFileSync(path.join(hermes, 'config.yaml'), 'utf8')).mcp_servers.mine.command, 'my-mcp');
  const checks = await until(async () => { const r = await api('GET', '/api/plugins/proton-pass'); return r.data.checks?.find((c) => c.id === 'signin' && c.state === 'ok') && r.data.checks; }, 'signed in');
  assert.equal(checks.find((c) => c.id === 'vault:s2').state, 'warn');

  // The MCP server exactly as Hermes would start it.
  const transport = new StdioClientTransport({ command: entry.command, args: entry.args, env: { ...entry.env, PATH: process.env.PATH }, stderr: 'pipe' });
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(transport);
  try {
    const names = (await client.listTools()).tools.map((t) => t.name);
    assert.deepEqual(names.sort(), ['pass_browser_tabs', 'pass_create_login', 'pass_fill_login', 'pass_fill_totp', 'pass_search', 'pass_status', 'pass_update_login']);
    const text = async (name, args) => { const r = await client.callTool({ name, arguments: args }); const t = r.content.map((c) => c.text).join('\n'); answers.push(t); return { t, isError: !!r.isError }; };
    const status = await text('pass_status', {});
    assert.match(status.t, /"token": "Agentbox"/);
    const found = await text('pass_search', { query: 'example' });
    assert.match(found.t, /s1\/i1/);
    const created = await text('pass_create_login', { vault: 'Agents', title: 'New tool', urls: ['https://tool.example.com'], password: `${MARKER}-given`, reason: 'store the account the user just made' });
    assert.equal(created.isError, false, created.t);
    const ro = await text('pass_update_login', { item_id: 's2/i3', title: 'x', reason: 'rename it' });
    assert.equal(ro.isError, true);
    assert.match(ro.t, /read only/);
    const noRead = await text('pass_reveal', { item_id: 's1/i1', field: 'password', reason: 'need it' });
    assert.equal(noRead.isError, true);
    const fill = await text('pass_fill_login', { item_id: 's1/i1', reason: 'sign in' });
    assert.equal(fill.isError, true, 'no browser here');
  } finally { await client.close(); }

  // The doors: the tool token only at the plugin's listener; other tokens not there.
  const info = JSON.parse(fs.readFileSync(toolsFile, 'utf8'));
  const toolToken = fs.readFileSync(info.tokenFile, 'utf8').trim();
  assert.match(info.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.notEqual(new URL(info.url).port, String(srv.port));
  const door = (token) => fetch(`${info.url}/v1/status`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status);
  assert.equal(await door(toolToken), 200);
  assert.equal(await door(TOKEN), 401, 'the board token is refused at the vault door');
  const mcpTokenFile = path.join(srv.dataDir, 'mcp-token');
  assert.equal(await door(fs.readFileSync(mcpTokenFile, 'utf8').trim()), 401, 'the board MCP token is refused at the vault door');
  assert.equal(await door(fs.readFileSync(path.join(srv.dataDir, 'system-bot-token'), 'utf8').trim()), 401, 'the system bot\'s token is refused at the vault door');
  const withTool = { Authorization: `Bearer ${toolToken}`, 'Content-Type': 'application/json' };
  for (const [m, p, b] of [['GET', '/api/plugins'], ['GET', '/api/plugins/proton-pass'], ['PUT', '/api/plugins/proton-pass', { settings: { allowRead: true } }], ['GET', '/api/sessions'], ['POST', '/api/plugins/proton-pass/checks/cli/install', {}]]) {
    const r = await api(m, p, b, withTool);
    assert.ok([401, 403].includes(r.status), `${m} ${p} with the tool token: ${r.status}`);
  }

  // Reading switched on by the owner: the tool appears.
  const read = await api('PUT', '/api/plugins/proton-pass', { settings: { allowRead: true } });
  assert.equal(read.status, 200);
  await until(() => fs.existsSync(toolsFile), 'restarted');
  const t2 = new StdioClientTransport({ command: entry.command, args: entry.args, env: { ...entry.env, PATH: process.env.PATH }, stderr: 'pipe' });
  const c2 = new Client({ name: 'test', version: '1' });
  await c2.connect(t2);
  try {
    assert.ok((await c2.listTools()).tools.some((t) => t.name === 'pass_reveal'));
  } finally { await c2.close(); }
  const log = await api('GET', '/api/plugins/proton-pass/sections/activity');
  assert.equal(log.status, 200);
  assert.match(JSON.stringify(log.data), /Saved a login · New tool/);

  // Switched off: entries and session gone.
  const off = await api('PUT', '/api/plugins/proton-pass', { enabled: false });
  assert.equal(off.status, 200);
  await until(() => !YAML.parse(fs.readFileSync(path.join(hermes, 'config.yaml'), 'utf8')).mcp_servers?.['proton-pass'], 'entry removed');
  assert.ok(!fs.existsSync(path.join(hermes, 'skills', 'proton-pass')));
  assert.ok(!fs.existsSync(path.join(pluginDir, 'session')));
  assert.ok(!fs.existsSync(toolsFile));
  const left = YAML.parse(fs.readFileSync(path.join(hermes, 'config.yaml'), 'utf8')).mcp_servers;
  assert.deepEqual(left.mine, { command: 'my-mcp' }, 'the user\'s entry stays');
  assert.deepEqual(Object.keys(left).sort(), ['agentbox-ui', 'mine'], 'only the backend\'s own board entry besides it');

  // The marker: in no answer, not in the backend's output, nowhere in the data dir but the fake's own "servers".
  for (const a of answers) assert.ok(!a.includes(MARKER), `an answer holds the marker: ${a.slice(0, 200)}`);
  assert.ok(!srv.log().includes(MARKER), 'the backend output holds the marker');
  assert.ok(!srv.log().includes(TOKEN_A), 'the backend output holds the token');
  for (const [f, text] of allText(srv.dataDir, ['fake-server.json', 'fake-calls.jsonl'])) {
    assert.ok(!text.includes(MARKER), `${f} holds the marker`);
    if (!f.endsWith(path.join('plugins', 'secrets.json'))) assert.ok(!text.includes(TOKEN_A), `${f} holds the token`);
  }
});
