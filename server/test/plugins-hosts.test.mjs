// A plugin's server from a URL setting (net:setting:<key>, ADR 0029) and the lifecycle of the chats a plugin
// opened (hermes.chat.events, ADR 0030): consent bound to the concrete host, consent again (and the server's
// token cleared) when the setting names another host, http only to localhost and only with the dev flag, and
// chatChanged only for the plugin's own chats. Everything in memory, no network.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createPluginCore, validateManifest } from '../src/plugins/core.mjs';
import { netFetch } from '../src/plugins/host.mjs';
import { baseUrlOf, urlHost } from '../src/plugins/oauth.mjs';
import { definePlugin } from '../src/plugins/api.mjs';

const MANIFEST = {
  id: 'tracker', name: 'Tracker', version: '1.0.0', apiVersion: 1,
  capabilities: ['storage', 'net:setting:serverUrl', 'hermes.chat', 'hermes.chat.events'],
  tabs: [{ id: 'tracker', label: 'Tracker', view: 'board' }],
  settings: [
    { key: 'serverUrl', type: 'string', label: 'Server', default: 'https://api.example.com' },
    { key: 'token', type: 'secret', label: 'API token', forHost: 'serverUrl' },
    { key: 'other', type: 'secret', label: 'Unbound secret' },
  ],
};

function harness({ config, httpLocalhost = false, autoEnable, def, manifest = MANIFEST, second = null } = {}) {
  const calls = [];
  const secrets = { tracker: { token: 'tok-1', other: 'keep' } };
  const events = [];
  const seen = { ctx: null, chats: [], other: [] };
  const stored = { chats: {} };
  let n = 0;
  const definition = def || definePlugin({
    async start(ctx) { seen.ctx = ctx; },
    async board() { return { kind: 'board', cards: [] }; },
    async chatChanged(ctx, ev) { seen.chats.push(ev); },
  });
  const plugins = [{ manifest, definition }];
  if (second) plugins.push(second(seen));
  const core = createPluginCore({
    plugins,
    deps: {
      config: { load: () => config || { plugins: { tracker: { enabled: true, granted: manifest.capabilities, hosts: { 'net:setting:serverUrl': 'api.example.com' }, settings: {} } } }, save: () => {} },
      secrets: { get: (id, k) => secrets[id]?.[k] || null, has: (id, k) => !!secrets[id]?.[k], set: (id, k, v) => { secrets[id] ||= {}; if (v == null) delete secrets[id][k]; else secrets[id][k] = v; } },
      storage: () => ({ get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] }),
      broadcast: (e, d) => events.push([e, d]), inbox: () => null, push: () => null, audit: () => {},
      hermes: { connected: () => true, chat: async () => ({ sessionId: `draft:${++n}` }), call: async () => ({}) },
      hash: (s) => crypto.createHash('sha256').update(s).digest('hex'), token: () => crypto.randomBytes(8).toString('hex'),
      log: () => {}, httpLocalhost, autoEnable,
      chats: { load: () => stored.chats, save: (c) => { stored.chats = JSON.parse(JSON.stringify(c)); } },
      fetch: async (url, init, opts) => { calls.push({ url, headers: init.headers, opts }); return { status: 200, ok: true, headers: {}, text: '{}' }; },
    },
  });
  return { core, calls, secrets, seen, stored, events, put: (body) => core.handle('PUT', '/api/plugins/tracker', body, { actor: 'test' }) };
}

describe('URL settings: urlHost and baseUrlOf', () => {
  test('https with a real host name; http and loopback only with the flag', () => {
    assert.equal(urlHost('https://plane.example.com/x'), 'plane.example.com');
    assert.equal(urlHost('http://plane.example.com'), null);
    assert.equal(urlHost('http://localhost:8080'), null);
    assert.equal(urlHost('http://localhost:8080', { httpLocal: true }), 'localhost');
    assert.equal(urlHost('http://127.0.0.1:8080', { httpLocal: true }), '127.0.0.1');
    assert.equal(urlHost('http://plane.example.com', { httpLocal: true }), null, 'http only for loopback, also with the flag');
    assert.equal(urlHost('http://10.0.0.5', { httpLocal: true }), null);
    assert.equal(urlHost('https://user:pw@plane.example.com'), null);
    assert.equal(urlHost('ftp://plane.example.com'), null);
    assert.equal(baseUrlOf('https://plane.example.com/'), 'https://plane.example.com');
    assert.equal(baseUrlOf(' https://example.com/plane/ '), 'https://example.com/plane');
    assert.equal(baseUrlOf('https://plane.example.com/?x=1'), null);
    assert.equal(baseUrlOf(''), null);
  });

  test('the manifest: net:setting:<key> names a string setting; forHost only on secrets with that capability; events need hermes.chat', () => {
    assert.deepEqual(validateManifest(MANIFEST, 'tracker'), []);
    const bad = (patch) => validateManifest({ ...MANIFEST, ...patch }, 'tracker').join('; ');
    assert.match(bad({ capabilities: ['net:setting:nope'] }), /nope must be a string setting/);
    assert.match(bad({ capabilities: ['net:setting:token'] }), /token must be a string setting/);
    assert.match(bad({ capabilities: ['hermes.chat.events'] }), /hermes\.chat\.events needs hermes\.chat/);
    assert.match(bad({ capabilities: ['storage'] }), /forHost needs the capability net:setting:serverUrl/);
    assert.match(bad({ settings: [...MANIFEST.settings.slice(0, 1), { key: 'x', type: 'string', label: 'X', forHost: 'serverUrl' }] }), /forHost is only for secrets/);
  });
});

describe('net:setting:<key>: consent bound to the concrete host', () => {
  test('the catalog names the concrete host; fetch reaches exactly it', async () => {
    const h = harness();
    await h.core.startAll();
    const info = (await h.core.handle('GET', '/api/plugins/tracker')).body;
    assert.deepEqual(info.hosts, { 'net:setting:serverUrl': 'api.example.com' });
    assert.ok(info.granted.includes('net:setting:serverUrl'));
    assert.equal(info.state, 'ok');
    await h.seen.ctx.http.fetch('https://api.example.com/v1/me', { headers: { 'x-api-key': 'tok-1' } });
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].opts.allow('api.example.com'), true);
    assert.equal(h.calls[0].opts.allow('evil.example.net'), false, 'a redirect elsewhere is refused');
    await assert.rejects(h.seen.ctx.http.fetch('https://evil.example.net/x'), /not granted/);
  });

  test('a fresh plugin: switching on needs consent to the host the setting names; consentHosts pins it', async () => {
    const h = harness({ config: { plugins: {} } });
    await h.core.startAll();
    const off = (await h.core.handle('GET', '/api/plugins/tracker')).body;
    assert.deepEqual(off.hosts, { 'net:setting:serverUrl': 'api.example.com' });
    let r = await h.put({ enabled: true });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /net:setting:serverUrl \(api\.example\.com\)/);
    // The client showed another host than the setting names (changed meanwhile): nothing happens.
    r = await h.put({ enabled: true, consent: MANIFEST.capabilities, consentHosts: { 'net:setting:serverUrl': 'other.example.com' } });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /changed to api\.example\.com/);
    r = await h.put({ enabled: true, consent: MANIFEST.capabilities, consentHosts: { 'net:setting:serverUrl': 'api.example.com' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.state, 'ok');
  });

  test('another host: consent again, the bound token cleared (an unbound secret stays), the plugin waits', async () => {
    const h = harness();
    await h.core.startAll();
    let r = await h.put({ settings: { serverUrl: 'https://tracker.example.org' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.state, 'consent');
    assert.match(r.body.message, /net:setting:serverUrl \(tracker\.example\.org\)/);
    assert.ok(!r.body.granted.includes('net:setting:serverUrl'));
    assert.deepEqual(r.body.hosts, { 'net:setting:serverUrl': 'tracker.example.org' });
    assert.equal(h.secrets.tracker.token, undefined, 'the token for api.example.com never goes to tracker.example.org');
    assert.equal(h.secrets.tracker.other, 'keep');
    assert.equal(r.body.values.token.configured, false);
    // Agreeing to the new host (and a new token in the same request) starts it again.
    r = await h.put({ consent: MANIFEST.capabilities, consentHosts: { 'net:setting:serverUrl': 'tracker.example.org' }, secrets: { token: 'tok-2' } });
    assert.equal(r.body.state, 'ok');
    assert.equal(h.secrets.tracker.token, 'tok-2');
    await h.seen.ctx.http.fetch('https://tracker.example.org/v1/me');
    await assert.rejects(h.seen.ctx.http.fetch('https://api.example.com/v1/me'), /not granted/, 'the old host is no longer reachable');
  });

  test('a new URL and a new token in one request: the new token stays', async () => {
    const h = harness();
    await h.core.startAll();
    await h.put({ settings: { serverUrl: 'https://tracker.example.org' }, secrets: { token: 'tok-new' } });
    assert.equal(h.secrets.tracker.token, 'tok-new');
  });

  test('the same host with another path keeps consent and token; an empty URL reaches nothing and asks nothing', async () => {
    const h = harness();
    await h.core.startAll();
    let r = await h.put({ settings: { serverUrl: 'https://api.example.com/plane/' } });
    assert.equal(r.body.state, 'ok');
    assert.equal(h.secrets.tracker.token, 'tok-1');
    r = await h.put({ settings: { serverUrl: '' } });
    assert.equal(r.body.state, 'ok', 'nothing to agree to: the plugin shows its own setup');
    assert.deepEqual(r.body.hosts, { 'net:setting:serverUrl': null });
    await assert.rejects(h.seen.ctx.http.fetch('https://api.example.com/v1/me'), /not granted/);
  });

  test('http: only to localhost, only with the dev flag, only through the URL setting', async () => {
    const off = harness();
    await off.core.startAll();
    let r = await off.put({ settings: { serverUrl: 'http://localhost:18080' } });
    assert.deepEqual(r.body.hosts, { 'net:setting:serverUrl': null }, 'without the flag http is no server at all');

    const on = harness({ httpLocalhost: true });
    await on.core.startAll();
    r = await on.put({ settings: { serverUrl: 'http://localhost:18080' } });
    assert.equal(r.body.state, 'consent');
    assert.deepEqual(r.body.hosts, { 'net:setting:serverUrl': 'localhost' });
    r = await on.put({ consent: MANIFEST.capabilities, consentHosts: { 'net:setting:serverUrl': 'localhost' } });
    assert.equal(r.body.state, 'ok');
    await on.seen.ctx.http.fetch('http://localhost:18080/api/v1/users/me/');
    assert.equal(on.calls.at(-1).opts.httpLocal, true);
    r = await on.put({ settings: { serverUrl: 'http://plane.example.com' } });
    assert.deepEqual(r.body.hosts, { 'net:setting:serverUrl': null }, 'http to a real host: never');
  });

  test('netFetch: http only with httpLocal, and then only to loopback hosts', async () => {
    const fake = async (url) => new Response(`{"url":"${url}"}`, { status: 200 });
    const allow = () => true;
    await assert.rejects(netFetch(fake, 'http://localhost:1/x', {}, { allow }), /not a declared host/);
    const r = await netFetch(fake, 'http://localhost:1/x', {}, { allow, httpLocal: true });
    assert.equal(r.status, 200);
    await assert.rejects(netFetch(fake, 'http://example.com/x', {}, { allow, httpLocal: true }), /not a declared host/);
  });
});

describe('hermes.chat.events: chatChanged for the plugin\'s own chats', () => {
  const other = (seen) => ({
    manifest: { id: 'other', name: 'Other', version: '1.0.0', apiVersion: 1, capabilities: ['hermes.chat', 'hermes.chat.events'], tabs: [] },
    definition: definePlugin({ async start(ctx) { seen.otherCtx = ctx; }, async chatChanged(ctx, ev) { seen.other.push(ev); } }),
  });
  const config = { plugins: {
    tracker: { enabled: true, granted: MANIFEST.capabilities, hosts: { 'net:setting:serverUrl': 'api.example.com' }, settings: {} },
    other: { enabled: true, granted: ['hermes.chat', 'hermes.chat.events'], settings: {} },
  } };

  test('started, a column, a finished turn with the last answer, archived, deleted: only to the plugin that opened it', async () => {
    const h = harness({ config, second: other });
    await h.core.startAll();
    const { sessionId: chatId } = await h.seen.ctx.hermes.chat({ title: 'WEB-1', text: 'Work on it' });
    assert.equal(h.core.ownsChat(chatId), true);
    assert.equal(h.core.ownsChat('sess-unrelated'), false);
    // A chat nobody opened: nothing.
    assert.equal(await h.core.chatSeen({ sessionId: 'sess-unrelated', column: 'waiting', running: false }), false);
    await h.core.chatStarted(chatId, 'sess-1', { title: 'WEB-1' });
    assert.equal(h.core.ownsChat('sess-1'), true);
    await h.core.chatSeen({ sessionId: 'sess-1', column: 'doing', running: true }); // as started: no event
    let text = 0;
    await h.core.chatSeen({ sessionId: 'sess-1', column: 'waiting', running: false, lastAssistantText: () => { text++; return 'Opened PR #12.'; } });
    await h.core.chatSeen({ sessionId: 'sess-1', column: 'waiting', running: false, lastAssistantText: () => { text++; return 'x'; } }); // unchanged
    await h.core.chatSeen({ sessionId: 'sess-1', column: 'done', running: false });
    await h.core.chatSeen({ sessionId: 'sess-1', column: 'done', running: false, archived: true });
    await h.core.chatGone('sess-1');
    assert.deepEqual(h.seen.chats.map((e) => [e.event, e.column, e.chatId, e.sessionId]), [
      ['started', 'doing', chatId, 'sess-1'],
      ['turn', 'waiting', chatId, 'sess-1'],
      ['column', 'done', chatId, 'sess-1'],
      ['archived', 'done', chatId, 'sess-1'],
      ['deleted', 'done', chatId, 'sess-1'],
    ]);
    assert.equal(h.seen.chats[1].lastAssistantText, 'Opened PR #12.');
    assert.equal(typeof h.seen.chats[1].finishedAt, 'number');
    assert.equal(text, 1, 'the last answer is read only for a finished turn');
    assert.deepEqual(h.seen.other, [], 'another plugin never hears about it');
    assert.equal(h.core.ownsChat('sess-1'), false);
  });

  test('the last state seen survives a restart: a turn that finished meanwhile is reported', async () => {
    const h = harness({ config, second: other });
    await h.core.startAll();
    const { sessionId: chatId } = await h.seen.ctx.hermes.chat({ text: 'x' });
    await h.core.chatStarted(chatId, 'sess-9');
    // A new process: a fresh core that loads the saved chats.
    const h3 = { seen: { chats: [] } };
    const core3 = createPluginCore({ plugins: [{ manifest: MANIFEST, definition: definePlugin({ async chatChanged(ctx, ev) { h3.seen.chats.push(ev); } }) }], deps: {
      config: { load: () => config, save: () => {} },
      secrets: { get: () => null, has: () => false, set: () => {} },
      storage: () => ({ get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] }),
      broadcast: () => {}, inbox: () => null, push: () => null, audit: () => {},
      hermes: { connected: () => true, chat: async () => ({}), call: async () => ({}) },
      hash: (s) => s, token: () => 't', log: () => {},
      chats: { load: () => h.stored.chats, save: () => {} },
    } });
    await core3.startAll();
    await core3.chatSeen({ sessionId: 'sess-9', column: 'waiting', running: false, lastAssistantText: () => 'done' });
    assert.deepEqual(h3.seen.chats.map((e) => e.event), ['turn']);
  });

  test('without the capability granted: no events', async () => {
    const h = harness({ config: { plugins: { tracker: { enabled: true, granted: MANIFEST.capabilities.filter((c) => c !== 'hermes.chat.events'), hosts: { 'net:setting:serverUrl': 'api.example.com' }, settings: {} } } } });
    await h.core.startAll();
    // Not all capabilities granted: the plugin waits for consent and hears nothing.
    assert.equal((await h.core.handle('GET', '/api/plugins/tracker')).body.state, 'consent');
    assert.equal(await h.core.chatStarted('draft:1', 'sess-1'), false);
  });
});

describe('plugins that are on from the start (a box: Paseo)', () => {
  const plain = { ...MANIFEST, capabilities: ['storage', 'hermes.chat'], settings: [] };
  const after = async (entry) => {
    const h = harness({ autoEnable: ['tracker'], manifest: plain, config: { plugins: entry ? { tracker: { settings: {}, hosts: {}, ...entry } } : {} } });
    await h.core.startAll();
    const { enabled, granted, state } = h.core.info('tracker');
    return { enabled, granted, state };
  };
  const running = { enabled: true, granted: plain.capabilities, state: 'ok' };

  test('never decided about: on with all rights', async () => {
    assert.deepEqual(await after(null), running);
    assert.deepEqual(await after({ enabled: false, granted: [] }), running);
  });

  test('on, but a right is missing after an update: granted', async () => {
    assert.deepEqual(await after({ enabled: true, granted: ['storage'] }), running);
  });

  test('switched off by the owner: stays off', async () => {
    assert.equal((await after({ enabled: false, granted: plain.capabilities })).enabled, false);
  });
});
