import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';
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

test('workspace draft follows agents before the first turn and transfers to the new chat', async (context) => {
  const token = 'test-board-token-0123456789';
  let started;
  const server = await startServer({
    AGENTBOX_UI_TOKEN: token, AGENTBOX_UI_PASEO: '',
    NODE_OPTIONS: '--import=' + new URL('./helpers/fake-paseo-client-hook.mjs', import.meta.url).href,
    FAKE_PASEO_AGENTS: JSON.stringify([agent]),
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
  const { session } = await (await request('sessions/' + encodeURIComponent(draft.id) + '/messages', { text: 'Summarize progress' })).json();
  assert.equal(session.agents[0].id, agent.id);
  for (let attempt = 0; attempt < 100 && !gateway.submitted().length; attempt++) await delay(50);
  assert.equal(gateway.submitted().length, 1);
  const [{ text }] = gateway.submitted();
  assert.match(text, /release/);
  assert.ok(text.includes(agent.id));
  assert.match(text, /Summarize progress/);
});
