// Agents started by an automation (labels.origin === 'automation', not linked to a chat) must not create an
// inbox entry or a push on agent-done/failed/limit. The plugin setting `quietLabels` (default empty: nothing
// is quieted) names the label filters whose events skip inbox and push; linked agents and agents without a
// matching label stay exactly as before.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { PaseoSource } from '../plugins/paseo/host/source.mjs';
import { fromSummary } from '../plugins/paseo/host/mcp-source.mjs';
import { paseoSettings } from '../plugins/paseo/host/settings.mjs';
import { createPluginCore, validateManifest } from '../src/plugins/core.mjs';
import { definePlugin } from '../src/plugins/api.mjs';

const summary = (over = {}) => ({
  id: 'a1', title: 'Background job', status: 'idle', needsAttention: false, attentionReason: null, pendingPermissions: [],
  labels: {}, updatedAt: '2026-12-20T12:00:00Z', archivedAt: null, ...over,
});

function fakeApi() {
  const items = new Map();
  const notifications = [];
  const api = {
    hermesHome: '/tmp',
    lang: () => 'en',
    log: { info() {}, warn() {}, error() {}, debug() {} },
    rootOf: (id) => id,
    knownSession: () => false,
    sessionTitle: () => 'Chat',
    isQuick: () => false,
    board: { attached: () => ({}), detached: () => null },
    cards: { changed() {} },
    sourcesChanged() {},
    limitsChanged() {},
    store: { toolRefs: () => [], toolResult: () => null },
    inbox: {
      get: (id) => items.get(id) || null,
      has: (id) => items.has(id),
      add: (it) => { if (items.has(it.id)) return null; items.set(it.id, it); return it; },
      update: (id, patch) => { const it = items.get(id); if (it) Object.assign(it, patch); },
      resolve: () => {},
      changed() {},
    },
    notify: (n) => notifications.push(n),
  };
  return { api, items, notifications };
}

// Drives an agent from busy (running) to done (idle) through the real state machine (onAgent), so
// observeAgent sees the busy -> not-busy transition it requires before it fires a 'done' event.
function finish(src, over = {}) {
  src.paseo.applyActive([fromSummary(summary({ status: 'running', ...over }))]);
  src.onAgent('a1');
  src.paseo.applyActive([fromSummary(summary({ status: 'idle', ...over }))]);
  src.onAgent('a1');
}

test('quiet label (origin=automation, unbridged): no inbox entry, no push', () => {
  const { api, items, notifications } = fakeApi();
  const src = new PaseoSource(api, { quietLabels: [{ labels: { origin: 'automation' }, unbridged: true }] });
  finish(src, { labels: { origin: 'automation' } });
  assert.equal(items.size, 0, 'no inbox item for a quiet-labelled, unbridged agent');
  assert.equal(notifications.length, 0, 'no push either');
});

test('linked (bridged to a chat) agent with the same label: unchanged, even though the label matches', () => {
  const { api, items, notifications } = fakeApi();
  const src = new PaseoSource(api, { quietLabels: [{ labels: { origin: 'automation' }, unbridged: true }] });
  src.linkAgent('s1', 'a1', 'created', Date.now() / 1000);
  finish(src, { labels: { origin: 'automation' } });
  assert.equal(items.size, 1, 'linked agents keep their inbox entry');
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].category, 'done');
});

test('no matching label: unchanged', () => {
  const { api, items, notifications } = fakeApi();
  const src = new PaseoSource(api, { quietLabels: [{ labels: { origin: 'automation' }, unbridged: true }] });
  finish(src, { labels: {} });
  assert.equal(items.size, 1, 'an agent without the quiet label is reported as usual');
  assert.equal(notifications.length, 1);
});

test('default (no quietLabels configured): every agent is reported, even unbridged automation agents', () => {
  const { api, items } = fakeApi();
  const src = new PaseoSource(api, {});
  finish(src, { labels: { origin: 'automation' } });
  assert.equal(items.size, 1, 'upstream default is empty: nothing is quieted unless configured');
});

test('settings: stored strings become filters, empty falls back to the env JSON, malformed entries are dropped', () => {
  const base = { stored: {}, env: () => '', hermesHome: '/tmp' };
  assert.deepEqual(paseoSettings(base).quietLabels, [], 'default empty upstream');
  assert.deepEqual(
    paseoSettings({ ...base, stored: { quietLabels: ['origin=automation,unbridged', 'team=ops,role=nightly', 'bogus', '=x', 'k='] } }).quietLabels,
    [{ labels: { origin: 'automation' }, unbridged: true }, { labels: { team: 'ops', role: 'nightly' }, unbridged: false }],
    'a stored setting wins; entries without a key=value pair are dropped',
  );
  assert.deepEqual(
    paseoSettings({ ...base, stored: { quietLabels: ['origin=automation'] }, env: () => '[{"labels":{"origin":"other"}}]' }).quietLabels,
    [{ labels: { origin: 'automation' }, unbridged: false }],
    'a stored setting overrides the env fallback',
  );
  const env = (key) => (key === 'AGENTBOX_UI_PASEO_QUIET_LABELS' ? '[{"labels":{"origin":"automation"}}]' : '');
  assert.deepEqual(paseoSettings({ ...base, env }).quietLabels, [{ labels: { origin: 'automation' }, unbridged: false }], 'env JSON as the operator fallback');
  const badEnv = (key) => (key === 'AGENTBOX_UI_PASEO_QUIET_LABELS' ? 'not json' : '');
  assert.deepEqual(paseoSettings({ ...base, env: badEnv }).quietLabels, [], 'invalid JSON falls back to empty, never throws');
});

test('the plugin manifest declares quietLabels as a string list, and update() accepts it', async () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../plugins/paseo/plugin.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateManifest(manifest, 'paseo', { privileged: true }), [], 'the manifest is valid');
  const def = manifest.settings.find((s) => s.key === 'quietLabels');
  assert.equal(def?.type, 'string[]');
  assert.ok(def.label && def.description, 'shown in the UI with a label and a description');

  const stored = { settings: {} };
  const core = createPluginCore({
    plugins: [{ manifest, definition: definePlugin({}) }],
    deps: {
      config: { load: () => ({ plugins: { paseo: { enabled: true, granted: manifest.capabilities, settings: stored.settings } } }), save: (c) => { stored.settings = c.plugins.paseo.settings; } },
      secrets: { get: () => null, has: () => false, set: () => {} },
      storage: () => ({ get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] }),
      broadcast: () => {}, inbox: () => null, push: () => null, audit: () => {},
      hermes: { connected: () => false, chat: async () => ({}), call: async () => ({}) },
      hash: (s) => crypto.createHash('sha256').update(s).digest('hex'), token: () => crypto.randomBytes(8).toString('hex'),
      log: () => {},
      chats: { load: () => ({}), save: () => {} },
      fetch: async () => ({ status: 200, ok: true, headers: {}, text: '{}' }),
    },
  });
  await core.startAll();

  let r = await core.handle('PUT', '/api/plugins/paseo', { settings: { quietLabels: ['origin=automation,unbridged', '  '] } }, { actor: 'test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(paseoSettings({ stored: stored.settings, env: () => '', hermesHome: '/tmp' }).quietLabels, [{ labels: { origin: 'automation' }, unbridged: true }], 'the saved value reaches the plugin');

  r = await core.handle('PUT', '/api/plugins/paseo', { settings: { quietLabels: 'origin=automation' } }, { actor: 'test' });
  assert.equal(r.status, 400, 'a string instead of a list is refused');
});
