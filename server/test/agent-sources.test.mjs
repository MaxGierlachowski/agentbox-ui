// The host's extension points for bundled plugins (ADR 0033): the agent-source registry and the host part of a
// plugin in the plugin core (only bundled plugins may have one, it starts and stops with the plugin, and only a
// plugin switched off — not a restart — is told to undo what it set up).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSources } from '../src/agent-sources.mjs';
import { createPluginCore, validateManifest } from '../src/plugins/core.mjs';
import { definePlugin } from '../src/plugins/api.mjs';

const source = (p = {}) => ({
  id: 'demo', label: 'Demo',
  stopped: 0,
  status: () => ({ connected: true, canRespond: false, via: 'test' }),
  agentsFor: (sid) => (sid === 's1' ? [{ id: 'a1', title: 'A', state: 'running', rel: 'created' }] : []),
  sessions: () => ['s1'],
  owns: (id) => id === 'a1',
  openItems: () => [{ key: 'perm:1', sessionId: 's1', at: 1, agent: { id: 'a1' }, permission: { id: '1' } }],
  limits: { pool: () => [] },
  stop() { this.stopped++; },
  ...p,
});

describe('agent sources', () => {
  test('register: agents and open items carry the provider and its label; unregister stops it and names its chats', () => {
    const r = new AgentSources({ log: () => {} });
    const events = [];
    r.on('change', (e) => events.push(e));
    const src = source();
    const off = r.register(src);
    assert.deepEqual(r.agentsFor('s1').map((a) => [a.id, a.provider, a.providerLabel]), [['a1', 'demo', 'Demo']]);
    assert.deepEqual(r.agentsFor('other'), []);
    assert.deepEqual(r.infos(), [{ id: 'demo', label: 'Demo', connected: true, canRespond: false, via: 'test' }]);
    const [it] = r.openItems();
    assert.equal(it.source, 'agent');
    assert.equal(it.provider, 'demo');
    assert.equal(it.providerLabel, 'Demo');
    assert.equal(it.kind, 'permission');
    assert.equal(r.owner('a1'), src);
    assert.equal(r.owner('zz'), null);
    assert.ok(r.limits('demo'));
    off();
    assert.equal(src.stopped, 1);
    assert.equal(r.size, 0);
    assert.deepEqual(r.agentsFor('s1'), []);
    assert.deepEqual(r.openItems(), []);
    assert.deepEqual(events.map((e) => [e.id, e.registered, e.sessions]), [['demo', true, []], ['demo', false, ['s1']]]);
  });

  test('ids and required members are checked; "hermes" is the core\'s own', () => {
    const r = new AgentSources({ log: () => {} });
    assert.throws(() => r.register(source({ id: 'hermes' })), /invalid id/);
    assert.throws(() => r.register(source({ id: 'Bad Id' })), /invalid id/);
    assert.throws(() => r.register(source({ label: '' })), /label/);
    assert.throws(() => r.register(source({ agentsFor: null })), /agentsFor/);
  });

  test('limits are ignored without host.limits; a crashing source does not break the others', () => {
    const r = new AgentSources({ log: () => {} });
    r.register(source(), { limits: false });
    assert.equal(r.limits('demo'), null);
    r.register(source({ id: 'bad', agentsFor: () => { throw new Error('boom'); }, scan: () => { throw new Error('boom'); } }));
    assert.deepEqual(r.agentsFor('s1').map((a) => a.provider), ['demo']);
    assert.deepEqual([...r.scan()], []);
  });

  test('wake, thread items and image roots come from the sources', () => {
    const r = new AgentSources({ log: () => {} });
    r.register(source({ wake: (root) => root === 's1', threadTool: (n) => n === 'mcp__demo__create', threadItem: (row) => (row.tool_name === 'mcp__demo__create' ? { action: 'create', ref: 'a1', agentId: 'a1' } : null), imageRoots: () => ['/tmp/demo'], imageTempPrefixes: () => ['demo-'] }));
    assert.equal(r.wake('s1', 0), true);
    assert.equal(r.wake('s2', 0), false);
    assert.ok(r.threadSource('mcp__demo__create'));
    assert.equal(r.threadSource('terminal'), null);
    assert.deepEqual(r.threadItem({ tool_name: 'mcp__demo__create' }, new Map(), new Map()), { action: 'create', ref: 'a1', agentId: 'a1', provider: 'demo', providerLabel: 'Demo' });
    assert.deepEqual(r.imageRoots(), ['/tmp/demo']);
    assert.deepEqual(r.imageTempPrefixes(), ['demo-']);
  });
});

describe('host parts of bundled plugins', () => {
  const manifest = { id: 'hp', name: 'HP', version: '1.0.0', apiVersion: 1, capabilities: ['host.agents', 'host.hermes'], host: 'host/index.mjs', consentNote: 'Writes into Hermes.', tabs: [] };

  test('only bundled plugins may have one; installed packages are refused', () => {
    assert.deepEqual(validateManifest(manifest, 'hp', { privileged: true }), []);
    const errs = validateManifest(manifest, 'hp');
    assert.ok(errs.some((e) => /only for plugins bundled/.test(e)), errs.join('; '));
    assert.ok(validateManifest({ ...manifest, host: '../x.mjs' }, 'hp', { privileged: true }).length);
  });

  function core({ hostPart, enabled = true, granted = manifest.capabilities, source = 'bundled', log = () => {} }) {
    const cfg = { plugins: { hp: { enabled, granted, settings: {} } } };
    const api = [];
    const c = createPluginCore({
      plugins: [{ manifest, definition: definePlugin({}), hostPart, source }],
      deps: {
        dev: false, config: { load: () => cfg, save: () => {} },
        secrets: { get: () => null, has: () => false, set: () => {} }, storage: () => ({}), broadcast: () => {},
        inbox: () => null, push: () => null, audit: () => null, hermes: { connected: () => false, chat: async () => ({}), call: async () => ({}) },
        hash: (s) => s, token: () => 't', log,
        hostApi: (id, ctx) => { api.push([id, ctx]); return { ...ctx, extra: true }; },
      },
    });
    return { c, api };
  }

  test('starts with the host\'s api, shows its checks; switched off it is told "disabled", a restart is not', async () => {
    const reasons = [];
    const hostPart = {
      async start(api) {
        assert.equal(api.extra, true);
        assert.equal(api.granted('host.hermes'), true);
        assert.equal(api.granted('storage'), false);
        api.status('setup', 'half way');
        return { stop: (reason) => { reasons.push(reason); }, checks: () => [{ id: 'one', label: 'One', state: 'ok', detail: 'fine', action: { id: 'go', label: 'Set up' } }], fix: async () => ({ message: 'done' }) };
      },
    };
    const { c, api } = core({ hostPart });
    await c.startAll();
    assert.equal(api[0][0], 'hp');
    let info = (await c.handle('GET', '/api/plugins', null)).body.plugins.find((p) => p.id === 'hp');
    assert.equal(info.state, 'setup');
    assert.equal(info.consentNote, 'Writes into Hermes.');
    assert.deepEqual(info.checks.map((x) => [x.id, x.state, x.action?.id]), [['one', 'ok', 'go']]);
    const fixed = await c.handle('POST', '/api/plugins/hp/checks/one/go', {});
    assert.equal(fixed.status, 200);
    assert.equal(fixed.body.message, 'done');
    assert.equal((await c.handle('POST', '/api/plugins/hp/checks/one/nope', {})).status, 409);
    // A settings change restarts it: not "disabled".
    await c.handle('PUT', '/api/plugins/hp', { settings: {} });
    await c.handle('POST', '/api/plugins/hp/reload', {}).catch(() => {});
    await c.handle('PUT', '/api/plugins/hp', { enabled: false });
    assert.equal(reasons.at(-1), 'disabled');
    assert.ok(reasons.slice(0, -1).every((r) => r !== 'disabled'), reasons.join(','));
    info = (await c.handle('GET', '/api/plugins', null)).body.plugins.find((p) => p.id === 'hp');
    assert.equal(info.state, 'off');
    await c.stopAll();
    assert.equal(reasons.filter((r) => r === 'disabled').length, 1, 'stopping the backend is not switching off');
  });

  test('a Settings section of its own (ADR 0041): listed while it runs, view cleaned, actions routed, gone when off', async () => {
    const calls = [];
    const hostPart = {
      async start() {
        return {
          stop() {},
          sections: [{
            id: 'cfg', label: 'HP config', description: 'Its own section', icon: 'bot',
            view: (lang) => ({ notice: { tone: 'weird', title: `lang ${lang}` }, groups: [{ id: 'g', title: 'G', rows: [
              { id: 'a', label: 'A', control: { kind: 'switch', value: 1, action: 'flip' }, input: { provider: 'x', bad: { nested: true } } },
              { id: 'b', label: 'B', control: { kind: 'select', value: 'm1', action: 'pick', options: [{ value: 'm1' }], custom: { label: 'Own …' } } },
              { id: 'c', label: 'C', control: { kind: 'evil', action: 'x' } },
              { id: 'd', label: 'D', control: { kind: 'button', label: 'Go', action: 'Bad Action' } },
            ] }] }),
            action: async (id, input, actor) => { calls.push([id, input, actor]); if (id === 'boom') throw Object.assign(new Error('nope'), { status: 409 }); return { message: 'flipped' }; },
          }, { id: '../bad', label: 'x', view: () => ({}) }],
        };
      },
    };
    const { c } = core({ hostPart });
    await c.startAll();
    const info = (await c.handle('GET', '/api/plugins', null)).body.plugins.find((p) => p.id === 'hp');
    assert.deepEqual(info.sections, [{ id: 'cfg', label: 'HP config', description: 'Its own section', icon: 'bot' }]);
    const v = (await c.handle('GET', '/api/plugins/hp/sections/cfg', null, { query: new URLSearchParams('lang=de') })).body;
    assert.equal(v.notice.tone, 'default');
    const rows = v.groups[0].rows;
    assert.deepEqual(rows[0].control, { kind: 'switch', value: true, action: 'flip' });
    assert.deepEqual(rows[0].input, { provider: 'x' });
    assert.deepEqual(rows[1].control.options, [{ value: 'm1', label: 'm1' }]);
    assert.equal(rows[2].control, undefined);
    assert.equal(rows[3].control, undefined);
    const r = await c.handle('POST', '/api/plugins/hp/sections/cfg/actions/flip', { input: { value: true, provider: 'x' } }, { actor: 'max' });
    assert.equal(r.status, 200);
    assert.equal(r.body.message, 'flipped');
    assert.ok(r.body.view.groups.length);
    assert.deepEqual(calls[0].slice(0, 2), ['flip', { value: true, provider: 'x' }]);
    assert.equal((await c.handle('POST', '/api/plugins/hp/sections/cfg/actions/boom', {})).status, 409);
    assert.equal((await c.handle('GET', '/api/plugins/hp/sections/other', null)).status, 404);
    await c.handle('PUT', '/api/plugins/hp', { enabled: false });
    const off = (await c.handle('GET', '/api/plugins', null)).body.plugins.find((p) => p.id === 'hp');
    assert.equal(off.sections, undefined);
    assert.notEqual((await c.handle('GET', '/api/plugins/hp/sections/cfg', null)).status, 200);
    await c.stopAll();
  });

  test('a section\'s QR code and who asks (ADR 0054): a whole http(s) link with real modules, owner only when said', async () => {
    const seen = [];
    const bits = (size) => Buffer.alloc(size * size, 1).toString('base64');
    const link = `https://app.example/#offer=${'x'.repeat(600)}`;
    const hostPart = {
      async start() {
        return {
          stop() {},
          sections: [{
            id: 'cfg', label: 'HP', description: '', icon: 'bot',
            view: (lang, who) => { seen.push(['view', who]); return { groups: [{ id: 'g', rows: [{ id: 'none', label: 'N' }]}] }; },
            action: async (id, input, actor, ctx) => {
              seen.push(['action', ctx]);
              return { message: 'code shown', view: { groups: [{ id: 'g', rows: [
                { id: 'ok', label: 'OK', control: { kind: 'qr', value: link, qr: { size: 21, bits: bits(21) } } },
                { id: 'js', label: 'JS', control: { kind: 'qr', value: 'javascript:alert(1)', qr: { size: 21, bits: bits(21) } } },
                { id: 'short', label: 'Short', control: { kind: 'qr', value: link, qr: { size: 21, bits: bits(20) } } },
                { id: 'big', label: 'Big', control: { kind: 'qr', value: link, qr: { size: 999, bits: bits(21) } } },
              ] }] } };
            },
          }],
        };
      },
    };
    const logged = [];
    const { c } = core({ hostPart, log: (...a) => logged.push(a.join(' ')) });
    await c.startAll();
    await c.handle('GET', '/api/plugins/hp/sections/cfg', null, {});
    await c.handle('GET', '/api/plugins/hp/sections/cfg', null, { owner: true });
    assert.deepEqual(seen.splice(0), [['view', { owner: false }], ['view', { owner: true }]]);
    const r = await c.handle('POST', '/api/plugins/hp/sections/cfg/actions/show', { input: {} }, { actor: 'max', query: new URLSearchParams('lang=de'), owner: true });
    assert.deepEqual(seen.splice(0), [['action', { lang: 'de', owner: true }]]);
    const rows = r.body.view.groups[0].rows;
    // Never cut: a link cut short would pair nothing.
    assert.deepEqual(rows[0].control, { kind: 'qr', value: link, qr: { size: 21, bits: bits(21) } });
    assert.deepEqual(rows.slice(1).map((x) => x.control), [undefined, undefined, undefined]);
    await c.handle('POST', '/api/plugins/hp/sections/cfg/actions/show', { input: {} }, { actor: 'colleague', owner: 'yes' });
    assert.deepEqual(seen.splice(0), [['action', { lang: 'en', owner: false }]]);
    // Who did it and the action's message are logged, the view (with the link) is not.
    assert.ok(logged.some((l) => /show by max \(code shown\)/.test(l)), logged.join('\n'));
    assert.ok(!logged.join('\n').includes('offer='));
    await c.stopAll();
  });

  test('off by default: the host part never starts; an installed package never gets one', async () => {
    let started = 0;
    const hostPart = { async start() { started++; return { stop() {} }; } };
    const off = core({ hostPart, enabled: false });
    await off.c.startAll();
    assert.equal(started, 0);
    const installed = core({ hostPart, source: 'installed' });
    await installed.c.startAll();
    assert.equal(started, 0);
    assert.equal(installed.api.length, 0);
  });

  test('without consent to its host.* capabilities it waits for consent and does not start', async () => {
    let started = 0;
    const { c } = core({ hostPart: { async start() { started++; return { stop() {} }; } }, granted: [] });
    await c.startAll();
    assert.equal(started, 0);
    const info = (await c.handle('GET', '/api/plugins', null)).body.plugins.find((p) => p.id === 'hp');
    assert.equal(info.state, 'consent');
  });
});
