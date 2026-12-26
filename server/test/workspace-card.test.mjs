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
  assert.match(text, /Summarize progress/);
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
