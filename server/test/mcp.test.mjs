// The built-in MCP server (ADR 0031) end to end: the real backend with a fake Hermes gateway registers
// `agentbox-ui mcp` in config.yaml; an MCP client starts exactly that entry over stdio and calls every tool.
// Then the token's limits: only the board tools' routes, loopback only, text only, never deleting.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startServer, fakeHermesSchema } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';
import { TOOLS } from '../src/mcp-server.mjs';

const TOKEN = 'board-token-for-the-mcp-test';
const CONFIG = `# my Hermes config
model:
  default: some-model # keep this comment
mcp_servers:
  other:
    command: other-mcp # a server of the user
`;

const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });

let srv; let gw; let client; let hermesHome;
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };

async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out:\n${srv.log()}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    home: (dir) => {
      hermesHome = path.join(dir, 'hermes');
      fs.mkdirSync(hermesHome, { recursive: true });
      fs.writeFileSync(path.join(hermesHome, 'config.yaml'), CONFIG);
      started = fakeGateway(hermesHome, { handlers: { 'reload.mcp': () => ({ status: 'confirm_required', message: 'confirm' }), 'session.interrupt': () => ({ ok: true }) } });
    },
    stateDb: async (file) => {
      const db = await fakeHermesSchema(file);
      const now = Date.now() / 1000;
      const add = (id, title, rows) => {
        db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run(id, 'cli', title, now - 300, now - 10, rows.length);
        rows.forEach((m, i) => db.prepare('INSERT INTO messages (session_id, role, content, tool_calls, tool_name, tool_call_id, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(id, m.role, m.content ?? '', m.tool_calls ? JSON.stringify(m.tool_calls) : null, m.tool_name ?? null, m.tool_call_id ?? null, now - 300 + i));
      };
      add('s-alpha', 'Alpha deploy check', [
        { role: 'user', content: 'Check the deploy of the alpha service' },
        { role: 'assistant', content: '', tool_calls: [call('d1', 'delegate_task', { goal: 'Audit the alpha logs' })] },
        { role: 'tool', tool_name: 'delegate_task', tool_call_id: 'd1', content: JSON.stringify({ results: [{ task_index: 0, status: 'completed', summary: 'logs are clean' }] }) },
        { role: 'assistant', content: '', tool_calls: [call('t1', 'terminal', { command: 'cat big.log' })] },
        { role: 'tool', tool_name: 'terminal', tool_call_id: 't1', content: `LOG ${'x'.repeat(3000)}` },
        { role: 'assistant', content: 'The alpha deploy looks fine.' },
      ]);
      add('s-beta', 'Beta release notes', [
        { role: 'user', content: 'Write the beta release notes' },
        { role: 'assistant', content: 'Here are the beta notes.' },
      ]);
      db.close();
    },
  });
  gw = await started;
  await until(async () => (await (await fetch(`${srv.base}/api/health`, { headers: auth })).json()).gateway);
  // The MCP client starts the server exactly as Hermes would: from the registered entry.
  const entry = YAML.parse(fs.readFileSync(path.join(hermesHome, 'config.yaml'), 'utf8')).mcp_servers['agentbox-ui'];
  client = new Client({ name: 'mcp-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: entry.command, args: entry.args, env: { PATH: process.env.PATH, ...entry.env }, stderr: 'pipe' }));
});
test.after(async () => { await client?.close(); await gw?.close(); await srv?.stop(); });

const text = (r) => r.content.map((c) => c.text).join('\n');
async function tool(name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, `${name} failed: ${text(r)}`);
  return text(r);
}

test('registration: the entry is in config.yaml, comments and the user\'s server stay, no token or URL in the file; Hermes is asked to reload', async () => {
  const raw = fs.readFileSync(path.join(hermesHome, 'config.yaml'), 'utf8');
  assert.match(raw, /# my Hermes config/);
  assert.match(raw, /# keep this comment/);
  assert.match(raw, /# a server of the user/);
  const entry = YAML.parse(raw).mcp_servers['agentbox-ui'];
  assert.equal(entry.args[1], 'mcp');
  assert.match(entry.args[0], /bin[\\/]agentbox-ui\.mjs$/);
  assert.deepEqual(entry.env, { AGENTBOX_UI_MCP_HERMES_HOME: hermesHome, AGENTBOX_UI_MCP_PROFILE: 'default' });
  const disco = JSON.parse(fs.readFileSync(path.join(hermesHome, 'agentbox-ui-mcp.json'), 'utf8'));
  assert.equal(disco.url, srv.base);
  assert.equal(disco.tokenFile, path.join(srv.dataDir, 'mcp-token'));
  const token = fs.readFileSync(disco.tokenFile, 'utf8').trim();
  assert.ok(!raw.includes(token), 'the token itself is not in config.yaml');
  assert.equal(fs.statSync(disco.tokenFile).mode & 0o777, 0o600);
  await until(() => gw.calls.some((c) => c.method === 'reload.mcp'));
});

test('a profile no Agentbox UI serves: the tools say so instead of showing another profile\'s board', async () => {
  const work = path.join(hermesHome, 'profiles', 'work');
  fs.mkdirSync(work, { recursive: true });
  const c = new Client({ name: 'mcp-test-work', version: '1.0.0' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, '..', 'bin', 'agentbox-ui.mjs'), 'mcp'], env: { PATH: process.env.PATH, AGENTBOX_UI_MCP_HERMES_HOME: work, AGENTBOX_UI_MCP_PROFILE: 'work' }, stderr: 'pipe' }));
  try {
    assert.equal((await c.listTools()).tools.length, 15);
    const r = await c.callTool({ name: 'board_list', arguments: {} });
    assert.ok(r.isError);
    assert.match(text(r), /no Agentbox UI serves the board of Hermes profile "work"/);
  } finally { await c.close(); fs.rmSync(path.join(hermesHome, 'profiles'), { recursive: true, force: true }); }
});

test('tools/list: every tool with a description and an input schema', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), TOOLS.map((t) => t.name).sort());
  assert.equal(tools.length, 15);
  for (const t of tools) { assert.ok(t.description.length > 40, t.name); assert.equal(t.inputSchema.type, 'object'); }
  assert.match(client.getInstructions(), /HERMES_SESSION_ID/);
});

test('board_list: cards with id and column; search; column filter', async () => {
  const all = await tool('board_list');
  assert.match(all, /s-alpha \| waiting \| Alpha deploy check/);
  assert.match(all, /s-beta \| waiting \| Beta release notes/);
  const hit = await tool('board_list', { query: 'alpha' });
  assert.match(hit, /s-alpha/);
  assert.doesNotMatch(hit, /s-beta/);
  assert.equal(await tool('board_list', { column: 'doing' }), 'No cards match.');
});

test('thread_read: metadata and the latest messages, long tool output shortened, paging back', async () => {
  const t = await tool('thread_read', { session_id: 's-alpha' });
  assert.match(t, /^id: s-alpha\ntitle: Alpha deploy check\ncolumn: waiting/);
  assert.match(t, /user .*\nCheck the deploy of the alpha service/);
  assert.match(t, /assistant .*\nThe alpha deploy looks fine\./);
  assert.match(t, /tool terminal .*\nLOG x+… \[\d+ more chars\]/);
  assert.ok(t.length < 3000, 'the 3000-char tool output is cut');
  const last = await tool('thread_read', { session_id: 's-alpha', last: 1 });
  assert.match(last, /1 message\(s\); older ones exist \(before_message_id=\d+\)/);
  const before = Number(last.match(/before_message_id=(\d+)/)[1]);
  const older = (await tool('thread_read', { session_id: 's-alpha', before_message_id: before, last: 50 })).split('message(s)')[1];
  assert.match(older, /Check the deploy/);
  assert.doesNotMatch(older, /looks fine/);
});

test('card_create: starts a new chat in Hermes and the card is on the board', async () => {
  const out = await tool('card_create', { prompt: 'Summarise the gamma incident', title: 'Gamma incident' });
  const id = out.match(/started: (\S+) \|/)[1];
  await until(() => gw.submitted().some((p) => p.session_id === id && p.text === 'Summarise the gamma incident'));
  assert.ok(gw.calls.some((c) => c.method === 'session.create' && c.params.title === 'Gamma incident'));
  assert.match(await tool('board_list'), new RegExp(`${id} \\| \\w+ \\| Gamma incident`));
});

test('card_create draft + card_move doing: created first, started on the move', async () => {
  const out = await tool('card_create', { prompt: 'Plan the delta migration', draft: true });
  const draft = out.match(/\(not started\): (draft:\S+) \| new/)[1];
  assert.match(await tool('board_list', { column: 'new' }), new RegExp(draft));
  const moved = await tool('card_move', { session_id: draft, column: 'doing' });
  assert.match(moved, /^Started draft draft:/);
  await until(() => gw.submitted().some((p) => p.text === 'Plan the delta migration'));
});

test('thread_send and thread_interrupt reach Hermes', async () => {
  assert.match(await tool('thread_send', { session_id: 's-beta', text: 'Add a line about the fix' }), /^Sent\. s-beta/);
  assert.ok(gw.submitted().some((p) => p.session_id === 's-beta' && p.text === 'Add a line about the fix'));
  assert.match(await tool('thread_interrupt', { session_id: 's-beta' }), /Interrupt sent/);
  assert.ok(gw.calls.some((c) => c.method === 'session.interrupt' && c.params.session_id === 's-beta'));
});

test('card_move: done and back to auto, by mcp', async () => {
  assert.match(await tool('card_move', { session_id: 's-alpha', column: 'done' }), /s-alpha \| done .*moved-by-hand/);
  assert.match(await tool('board_list', { column: 'done' }), /s-alpha/);
  const board = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'board.json'), 'utf8'));
  assert.equal(board.overrides['s-alpha'].by, 'mcp');
  assert.match(await tool('card_move', { session_id: 's-alpha', column: 'auto' }), /s-alpha \| waiting/);
});

test('card_archive: archive and restore; archived cards only on request', async () => {
  assert.match(await tool('card_archive', { session_ids: ['s-beta'] }), /archived: s-beta .*archived/);
  assert.doesNotMatch(await tool('board_list'), /s-beta/);
  assert.match(await tool('board_list', { archived: 'only' }), /s-beta/);
  assert.match(await tool('card_archive', { session_ids: ['s-beta'], restore: true }), /restored: s-beta/);
  assert.match(await tool('board_list'), /s-beta/);
});

test('card_snooze: hidden until the time, shown with snoozed=true, cancel ends it', async () => {
  assert.match(await tool('card_snooze', { session_id: 's-alpha', minutes: 90 }), /^Snoozed until \S+Z: s-alpha .*snoozed-until/);
  assert.doesNotMatch(await tool('board_list'), /s-alpha/);
  assert.match(await tool('board_list', { snoozed: true }), /s-alpha/);
  assert.match(await tool('card_snooze', { session_id: 's-alpha', until: new Date(Date.now() + 86400000).toISOString() }), /Snoozed until/);
  assert.match(await tool('card_snooze', { session_id: 's-alpha', cancel: true }), /^Snooze ended: s-alpha/);
  assert.match(await tool('board_list'), /s-alpha/);
});

test('chat_start + chat_list: a Chat-tab chat, never a board card', async () => {
  const out = await tool('chat_start', { text: 'What time is it in Tokyo?' });
  const id = out.match(/Started chat (\S+)/)[1];
  assert.match(await tool('chat_list'), new RegExp(`${id} \\| \\w+ \\| What time is it in Tokyo\\?`));
  assert.doesNotMatch(await tool('board_list'), new RegExp(id));
  assert.match(await tool('thread_read', { session_id: id }), /chat tab: yes/);
});

test('agents_list + agent_timeline: the subagent a card started', async () => {
  const list = await tool('agents_list', { session_id: 's-alpha' });
  const agent = list.match(/^(hermes:\S+) \| hermes \|/m)?.[1];
  assert.ok(agent, list);
  assert.match(list, /Audit the alpha logs/);
  assert.match(await tool('agent_timeline', { agent_id: agent }), new RegExp(`^agent ${agent.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const unknown = await client.callTool({ name: 'agent_timeline', arguments: { agent_id: 'hermes:work:some-session' } });
  assert.ok(unknown.isError, 'another profile\'s session by id is not readable');
});

test('inbox_read: the note about reloading MCP servers', async () => {
  const out = await tool('inbox_read');
  assert.match(out, /0 open request\(s\)/);
  assert.match(out, /\[unread\] .*Board tools for chats are ready/);
});

test('errors come back as tool errors, not crashes', async () => {
  const r = await client.callTool({ name: 'thread_read', arguments: { session_id: 'nope' } });
  assert.ok(r.isError);
  assert.match(text(r), /not found/);
  const m = await client.callTool({ name: 'card_move', arguments: { session_id: 's-alpha', column: 'trash' } });
  assert.ok(m.isError);
});

test('the MCP token: only the tools\' routes, loopback only, text only, drafts are never deleted', async () => {
  const token = fs.readFileSync(path.join(srv.dataDir, 'mcp-token'), 'utf8').trim();
  const h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  assert.equal((await fetch(`${srv.base}/api/sessions?limit=5`, { headers: h })).status, 200);
  for (const [method, p] of [['GET', '/api/remote'], ['POST', '/api/pair'], ['GET', '/api/plugins'], ['GET', '/api/library'], ['POST', '/api/notify'], ['GET', '/api/hermes-file?path=/etc/hosts'], ['POST', '/api/board/archive'], ['POST', '/api/sessions/s-alpha/respond']]) {
    const res = await fetch(`${srv.base}${p}`, { method, headers: h, ...(method === 'POST' ? { body: '{}' } : {}) });
    assert.ok(res.status === 403 || res.status === 401, `${method} ${p}: ${res.status}`);
  }
  const files = await fetch(`${srv.base}/api/sessions`, { method: 'POST', headers: h, body: JSON.stringify({ text: 'x', files: [{ name: 'a', path: '/etc/hosts' }] }) });
  assert.equal(files.status, 400);
  const d = await (await fetch(`${srv.base}/api/sessions`, { method: 'POST', headers: h, body: JSON.stringify({ text: 'draft to keep', draft: true }) })).json();
  const del = await fetch(`${srv.base}/api/sessions/${encodeURIComponent(d.session.id)}/column`, { method: 'POST', headers: h, body: JSON.stringify({ column: 'done' }) });
  assert.equal(del.status, 403);
  // Through a tunnel or proxy (forwarding headers) the MCP token is worthless.
  assert.equal((await fetch(`${srv.base}/api/sessions`, { headers: { ...h, 'X-Forwarded-For': '1.2.3.4' } })).status, 401);
  // The board token still works for everything.
  assert.equal((await fetch(`${srv.base}/api/remote`, { headers: auth })).status, 200);
});
