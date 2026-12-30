import { createServer } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SubscribeRequestSchema, EmptyResultSchema } from '@modelcontextprotocol/sdk/types.js';

import { AgentSources } from '../src/agent-sources.mjs';
import { parseUserMessage } from '../src/user-markers.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';
import { PaseoSource } from '../plugins/paseo/host/source.mjs';
import { extraLinks } from '../plugins/paseo/host/links.mjs';
import { fromSummary } from '../plugins/paseo/host/mcp-source.mjs';

const agent = { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', title: 'Review', workspaceId: 'release', status: 'running' };

test('workspace membership follows later MCP agents and ignores other workspaces', () => {
  const agents = new Map();
  const linked = () => extraLinks({ agents, direct: () => [], workspaces: { card: { id: 'release' } } }).bySession.get('card');
  assert.equal(linked(), undefined);
  agents.set(agent.id, fromSummary(agent));
  assert.equal(linked().get(agent.id).via, 'workspace');
  agents.set(agent.id, fromSummary({ ...agent, workspaceId: 'other' }));
  assert.equal(linked(), undefined);
});

for (const ownership of ['steers', 'label']) {
  test('a workspace is secondary to an existing chat via ' + ownership, () => {
    const source = new PaseoSource({
      hermesHome: process.cwd(), knownSession: () => true, rootOf: (id) => id,
      board: { workspaces: () => ({ draft: { id: 'release' } }), attached: () => ({}), detached: () => null },
    }, {});
    source.paseo.agents.set(agent.id, { ...agent, labels: ownership === 'label' ? { origin_ref: 'chat' } : {} });
    if (ownership === 'steers') {
      source.agentSessions.set(agent.id, new Set(['chat']));
      source.sessionAgents.set('chat', new Map([[agent.id, { rel: 'steers' }]]));
    }
    assert.equal(source.chatOfAgent(agent.id), 'chat');
  });
}

test('workspace draft follows agents before the first turn and transfers to the new chat', async (context) => {
  const token = 'test-board-token-0123456789';
  let started;
  const server = await startServer({
    AGENTBOX_UI_TOKEN: token, AGENTBOX_UI_PASEO: '',
    NODE_OPTIONS: '--import=' + new URL('./helpers/fake-paseo-client-hook.mjs', import.meta.url).href,
    FAKE_PASEO_AGENTS: JSON.stringify([agent]),
    FAKE_PASEO_UPDATES: JSON.stringify([agent, { ...agent, status: 'idle' }]),
  }, { sessions: [], home: (dir) => { started = fakeGateway(join(dir, 'hermes')); } });
  const gateway = await started;
  context.after(async () => { await gateway.close(); await server.stop(); });
  const request = async (path, body, method = body ? 'POST' : 'GET') => fetch(server.base + '/api/' + path, {
    method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const enabled = await request('plugins/paseo', {
    enabled: true, consent: ['host.agents', 'host.limits', 'host.library', 'host.hermes'], settings: { source: 'daemon' },
  }, 'PUT');
  assert.equal(enabled.status, 200);
  const route = 'agent-workspaces';
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await request(route + '?provider=paseo')).ok && (await (await request('health')).json()).gateway) break;
    await delay(50);
  }
  const listing = await request(route + '?provider=paseo');
  assert.equal(listing.status, 200, await listing.text());
  assert.equal((await request(route, { provider: 'paseo', workspaceId: 'unknown' })).status, 404);
  const { session: draft } = await (await request(route, { provider: 'paseo', workspaceId: 'release' })).json();
  const repeated = await (await request(route, { provider: 'paseo', workspaceId: 'release' })).json();
  assert.equal(repeated.session.id, draft.id);
  assert.equal(draft.draft, true);
  assert.equal(draft.title, 'Release notes');
  assert.equal(draft.column, 'doing');
  assert.equal(draft.agents[0].id, agent.id);
  assert.equal(gateway.calls.some(({ method }) => ['session.create', 'prompt.submit'].includes(method)), false);
  writeFileSync(join(server.home, 'publish-updates'), 'ready');
  const history = async () => (await (await request('inbox')).json()).items.find((item) => item.kind === 'agent-done');
  for (let attempt = 0; attempt < 80 && !await history(); attempt++) await delay(50);
  const event = await history();
  assert.equal(event.sessionId, draft.id);
  const { session } = await (await request('sessions/' + encodeURIComponent(draft.id) + '/messages', { text: 'Summarize progress' })).json();
  assert.equal(session.agents[0].id, agent.id);
  const previous = await request('sessions/' + encodeURIComponent(draft.id));
  assert.deepEqual([event.title, (await history()).sessionId, previous.status], [draft.title, session.id, 200]);
  for (let attempt = 0; attempt < 100 && !gateway.submitted().length; attempt++) await delay(50);
  assert.equal(gateway.submitted().length, 1);
  const [{ text }] = gateway.submitted();
  assert.match(text, /release/);
  assert.ok(text.includes(agent.id));
  assert.equal(parseUserMessage(text).text, 'Paseo · Release notes (release)\n\nSummarize progress');
  const stale = await request('sessions/' + encodeURIComponent(draft.id) + '/messages', { text: 'Retry' });
  assert.equal(stale.status, 404);
});

test('daemon startup includes agents beyond the first page', async (context) => {
  await import('./helpers/fake-paseo-client-hook.mjs');
  const source = new PaseoSource({ hermesHome: process.cwd() }, {});
  process.env.FAKE_PASEO_PAGE = '1';
  process.env.FAKE_PASEO_AGENTS = JSON.stringify([agent]);
  context.after(() => {
    delete process.env.FAKE_PASEO_PAGE;
    delete process.env.FAKE_PASEO_AGENTS;
    return source.paseo.close();
  });
  await source.paseo.connectDaemon({ subscribe: true });
  assert.equal(source.paseo.agents.get(agent.id)?.workspaceId, agent.workspaceId);
});

test('the picker follows daemon availability even with a connected MCP source', () => {
  const sources = new AgentSources();
  const source = new PaseoSource({ hermesHome: process.cwd() }, {});
  sources.register(source);
  source.paseo.mode = 'mcp';
  source.paseo.connected = true;
  assert.ok(!sources.infos()[0].workspaces);
  source.paseo.daemonOk = true;
  assert.equal(sources.infos()[0].workspaces, true);
});

async function startPeer(sessionId) {
  let subscribed = false;
  const peer = new McpServer({ name: 'paseo', version: 'test' });
  peer.server.registerCapabilities({ resources: { subscribe: true } });
  peer.registerResource('agents', 'paseo://agents', {}, async (uri) => ({
    contents: [{ uri: uri.href, text: JSON.stringify({ agents: [agent] }) }],
  }));
  peer.server.setRequestHandler(SubscribeRequestSchema, () => { subscribed = true; return {}; });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => sessionId });
  await peer.connect(transport);
  return { peer, transport, get subscribed() { return subscribed; } };
}

test('the existing HTTP subscription accepts a workspace card without daemon access', async (context) => {
  let current = await startPeer('first');
  let ended = false;
  const http = createServer((request, response) => {
    if (request.method === 'DELETE') ended = true;
    const session = request.headers['mcp-session-id'];
    if (session && session !== current.transport.sessionId) return response.writeHead(404).end();
    return current.transport.handleRequest(request, response);
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  context.after(async () => { await current.peer.close(); http.close(); });
  const token = 'sample-board-token-0123456789';
  const board = await startServer({
    AGENTBOX_UI_TOKEN: token, AGENTBOX_UI_PASEO: '',
    NODE_OPTIONS: '--import=' + new URL('./helpers/fake-paseo-client-hook.mjs', import.meta.url).href,
    FAKE_PASEO_CLIENT_FAIL: '1', PASEO_MCP_URL: 'http://127.0.0.1:' + http.address().port + '/mcp',
  }, { sessions: [] });
  context.after(() => board.stop());
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const enabled = await fetch(board.base + '/api/plugins/paseo', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: true, consent: ['host.agents', 'host.limits', 'host.library', 'host.hermes'], settings: { source: 'mcp' } }),
  });
  assert.equal(enabled.status, 200);
  for (let attempt = 0; attempt < 100 && !current.subscribed; attempt++) await delay(50);
  assert.ok(current.subscribed);
  const previous = current;
  current = await startPeer('second');
  await previous.peer.close();
  for (let attempt = 0; attempt < 150 && !current.subscribed; attempt++) await delay(100);
  assert.ok(current.subscribed, 'Agentbox subscribed again after the MCP server restarted');
  const { peer } = current;
  assert.ok(peer.server.getClientCapabilities().experimental['agentbox/workspaceCard']);
  await peer.server.request({
    method: 'agentbox/workspaceCard', params: { id: 'release', title: 'Release notes', project: 'Docs' },
  }, EmptyResultSchema, { timeout: 3000 });
  const { sessions } = await (await fetch(board.base + '/api/sessions', { headers })).json();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].draft, true);
  assert.equal(sessions[0].title, 'Release notes');
  assert.equal(sessions[0].agents[0].id, agent.id);
  assert.ok(ended, 'the expired session was explicitly terminated');
});

test('daemon disconnection and recovery update picker availability', async (context) => {
  await import('./helpers/fake-paseo-client-hook.mjs');
  const source = new PaseoSource({ hermesHome: process.cwd() }, {});
  const paseo = source.paseo;
  context.after(() => paseo.close());
  const changes = [];
  paseo.on('status', () => changes.push(source.status().workspaces));
  await paseo.connectDaemon({ subscribe: true });
  for (const status of ['disconnected', 'connected']) {
    paseo.client.getConnectionState = () => ({ status });
    await delay(1200);
  }
  assert.deepEqual(changes, [true, false, true]);
});

test('auto mode retries HTTP after falling back to an available daemon', async (context) => {
  await import('./helpers/fake-paseo-client-hook.mjs');
  let current;
  const http = createServer((request, response) => {
    if (!current) return response.writeHead(503).end();
    return current.transport.handleRequest(request, response);
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + http.address().port + '/mcp';
  const { paseo } = new PaseoSource({ hermesHome: process.cwd(), board: { createWorkspaceDraft() {} } }, { source: 'auto', mcp: { url } });
  context.after(async () => { await paseo.close(); await current?.peer.close(); http.close(); });
  const retries = [];
  paseo.later = (ms, retry) => { if (ms > 1000) retries.push(retry); };
  await paseo.connect();
  assert.equal(paseo.mode, 'daemon');
  assert.equal(retries.length, 1);
  current = await startPeer('late');
  await retries.shift()();
  assert.equal(paseo.mode, 'mcp');
  assert.ok(current.subscribed);
  assert.ok(current.peer.server.getClientCapabilities().experimental['agentbox/workspaceCard']);
});

test('a live socket cannot make a failed agent sync ready', async (context) => {
  await import('./helpers/fake-paseo-client-hook.mjs');
  const { paseo } = new PaseoSource({ hermesHome: process.cwd() }, {});
  process.env.FAKE_PASEO_LIST_FAIL = '1';
  context.after(() => { delete process.env.FAKE_PASEO_LIST_FAIL; return paseo.close(); });
  await paseo.connectDaemon({ subscribe: true });
  await delay(1200);
  assert.equal(paseo.connected, false);
  assert.equal(paseo.daemonOk, false);
});

test('workspace drafts respect team access and keep their creator when started', async (context) => {
  const { person, startTeam, until } = await import('./helpers/team.mjs');
  const box = await startTeam({
    AGENTBOX_UI_PASEO: '',
    NODE_OPTIONS: '--import=' + new URL('./helpers/fake-paseo-client-hook.mjs', import.meta.url).href,
  });
  context.after(() => box.stop());
  const owner = person('owner', 'owner');
  const creator = person('creator', 'admin');
  const limited = person('limited', 'admin', { projects: ['other'] });
  const enabled = await box.api(owner, 'PUT', '/api/plugins/paseo', {
    enabled: true, consent: ['host.agents', 'host.limits', 'host.library', 'host.hermes'], settings: { source: 'daemon' },
  });
  assert.equal(enabled.status, 200);
  const route = '/api/agent-workspaces';
  const choice = { provider: 'paseo', workspaceId: 'release' };
  const list = (who) => box.api(who, 'GET', route + '?provider=paseo');
  assert.equal((await list(limited)).status, 409);
  assert.equal((await box.api(limited, 'POST', route, choice)).status, 409);
  await until(async () => (await list(creator)).status === 200, 'workspace list');
  const draft = (await box.api(creator, 'POST', route, choice)).body.session;
  assert.equal(draft.createdBy, creator.id);
  const started = await box.api(owner, 'POST', '/api/sessions/' + encodeURIComponent(draft.id) + '/messages', { text: 'Review' });
  assert.equal(started.body.session.createdBy, creator.id);
  assert.equal((await box.api(limited, 'GET', '/api/sessions/' + encodeURIComponent(draft.id))).status, 404);
});
