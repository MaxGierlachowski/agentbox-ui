// Settings → Paseo (ADR 0041): the plugin's section reads the daemon's config and catalog and writes only through
// Paseo's config API (a fake client here: config.get / config.patch / providers.snapshot, merging a patch the
// way the daemon does). A default model is an additionalModels entry with isDefault; entries already there stay;
// every write backs up config.json and can be undone; credentials never reach the view.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigSection } from '../plugins/paseo/config-section.mjs';

function fakeDaemon() {
  const config = {
    idleRuntimeCleanup: true,
    relay: { enabled: false },
    providers: {
      claude: { enabled: true, additionalModels: [{ id: 'claude-opus-5-6', label: 'Opus 5.6', isDefault: true }], options: { thinking: 'high' } },
      'claude-work': { enabled: false, extends: 'claude', label: 'Claude (Work)', env: { CLAUDE_CONFIG_DIR: '/secret/dir', ANTHROPIC_API_KEY: 'sk-secret' } },
      codex: { enabled: false },
    },
  };
  const catalog = [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }, { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }];
  const patches = [];
  // Like Paseo: providers merged per id and field, everything else replaced.
  const merge = (patch) => {
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'providers') for (const [id, p] of Object.entries(v)) config.providers[id] = { ...config.providers[id], ...p };
      else config[k] = v;
    }
  };
  const snapshot = () => ({
    entries: Object.entries(config.providers).map(([id, p]) => {
      if (id !== 'claude') return { provider: id, label: p.label || id, status: 'unavailable', enabled: p.enabled !== false, models: [] };
      const models = catalog.map((m) => ({ ...m }));
      for (const a of p.additionalModels || []) { const i = models.findIndex((m) => m.id === a.id); if (i >= 0) models[i] = { ...models[i], ...a }; else models.push({ ...a }); }
      if (!models.some((m) => m.isDefault)) models[0].isDefault = true;
      return { provider: id, label: 'Claude', status: 'ready', enabled: p.enabled !== false, models };
    }),
  });
  const client = { config: { get: async () => ({ config: structuredClone(config) }), patch: async (p) => { patches.push(structuredClone(p)); merge(p); return { config: structuredClone(config) }; } }, providers: { snapshot: async () => snapshot() } };
  return { config, patches, client };
}

function setup() {
  const d = fakeDaemon();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paseo-home-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ version: 1 }));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paseo-data-'));
  let t = 1_700_000_000_000;
  let n = 0;
  const backup = () => { const file = path.join(dataDir, `config-${++n}.json`); fs.copyFileSync(path.join(home, 'config.json'), file); return file; };
  const section = createConfigSection({ client: async () => d.client, backup, now: () => (t += 1000) });
  return { d, section, dataDir };
}
const row = (view, group, id) => view.groups.find((g) => g.id === group)?.rows.find((r) => r.id === id);

test('the view: providers, the default model with the hand-made entry, custom models, no credentials', async () => {
  const { section } = setup();
  const v = await section.view('de');
  assert.deepEqual(v.groups.map((g) => g.id), ['providers', 'default-model', 'custom-models', 'agents', 'read-only']);
  assert.deepEqual(v.groups[0].rows.map((r) => r.input.provider), ['claude', 'claude-work', 'codex']);
  const def = row(v, 'default-model', 'default:claude');
  assert.equal(def.control.value, 'claude-opus-5-6');
  assert.ok(def.control.options.some((o) => o.value === 'claude-opus-5-6'));
  assert.ok(def.control.custom);
  assert.equal(row(v, 'custom-models', 'custom:claude:claude-opus-5-6').badge.text, 'Standard');
  assert.equal(row(v, 'agents', 'idleRuntimeCleanup').control.value, true);
  assert.equal(row(v, 'read-only', 'options:claude').control.value, 'thinking');
  const text = JSON.stringify(v);
  for (const secret of ['sk-secret', '/secret/dir', 'CLAUDE_CONFIG_DIR', 'high']) assert.ok(!text.includes(secret), secret);
});

test('a catalog model as default: the flag moves, the hand-made entry stays; backup and undo', async () => {
  const { d, section, dataDir } = setup();
  await section.action('default-model', { provider: 'claude', value: 'claude-sonnet-5-5' });
  assert.deepEqual(d.patches.at(-1), { providers: { claude: { additionalModels: [{ id: 'claude-opus-5-6', label: 'Opus 5.6' }, { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', isDefault: true }] } } });
  assert.equal(row(await section.view('en'), 'default-model', 'default:claude').control.value, 'claude-sonnet-5-5');
  assert.equal(fs.readdirSync(dataDir).length, 1);
  const v = await section.view('en');
  assert.equal(v.notice.button.action, 'undo');
  await section.action('undo', {});
  assert.deepEqual(d.config.providers.claude.additionalModels, [{ id: 'claude-opus-5-6', label: 'Opus 5.6', isDefault: true }]);
  assert.equal((await section.view('en')).notice, undefined);
  await assert.rejects(section.action('undo', {}), (e) => e.status === 409);
});

test('a custom id with a label; Paseo default clears the flag only; remove; other providers untouched', async () => {
  const { d, section } = setup();
  await section.action('default-model', { provider: 'claude-work', value: 'claude-opus-6-preview', label: 'Opus 6 Preview' });
  assert.deepEqual(d.config.providers['claude-work'].additionalModels, [{ id: 'claude-opus-6-preview', label: 'Opus 6 Preview', isDefault: true }]);
  assert.equal(d.config.providers['claude-work'].env.ANTHROPIC_API_KEY, 'sk-secret');
  assert.deepEqual(d.config.providers.claude.additionalModels, [{ id: 'claude-opus-5-6', label: 'Opus 5.6', isDefault: true }]);
  await section.action('default-model', { provider: 'claude', value: '' });
  assert.deepEqual(d.config.providers.claude.additionalModels, [{ id: 'claude-opus-5-6', label: 'Opus 5.6' }]);
  await section.action('remove-model', { provider: 'claude-work', model: 'claude-opus-6-preview' });
  assert.deepEqual(d.config.providers['claude-work'].additionalModels, []);
  // Every write was a providers patch of exactly one provider, never env or options.
  for (const p of d.patches) { assert.deepEqual(Object.keys(p), ['providers']); for (const v of Object.values(p.providers)) assert.deepEqual(Object.keys(v), ['additionalModels']); }
});

test('switches and checks: providers on/off, agent switches, refusals', async () => {
  const { d, section } = setup();
  await section.action('enabled', { provider: 'codex', value: true });
  assert.equal(d.config.providers.codex.enabled, true);
  await section.action('switch', { key: 'resumeOnStartup', value: true });
  assert.equal(d.config.resumeOnStartup, true);
  await assert.rejects(section.action('switch', { key: 'relay', value: true }), (e) => e.status === 400);
  await assert.rejects(section.action('enabled', { provider: 'nope', value: true }), (e) => e.status === 404);
  await assert.rejects(section.action('enabled', { provider: '../x', value: true }), (e) => e.status === 404);
  await assert.rejects(section.action('default-model', { provider: 'claude', value: '--flag' }), (e) => e.status === 400);
  await assert.rejects(section.action('remove-model', { provider: 'claude', model: 'unknown' }), (e) => e.status === 404);
  await assert.rejects(section.action('drop-everything', {}), (e) => e.status === 404);
  await section.action('undo', {});
  assert.equal(d.config.resumeOnStartup, false);
});

test('a provider that is not installed is not in the list, unless the config names it', async () => {
  const client = { config: { get: async () => ({ config: { providers: { claude: {}, 'claude-work': { extends: 'claude' } } } }) }, providers: { snapshot: async () => ({ entries: [
    { provider: 'claude', status: 'ready', enabled: true, models: [] }, { provider: 'claude-work', status: 'unavailable', enabled: true },
    { provider: 'gemini', status: 'unavailable', enabled: true }, { provider: 'opencode', status: 'unavailable', enabled: true },
  ] }) } };
  const { groups } = await createConfigSection({ client: async () => client }).view('en');
  const rows = groups.find((g) => g.id === 'providers').rows;
  assert.deepEqual(rows.map((r) => [r.input.provider, r.control.value]), [['claude', true], ['claude-work', false]]);
});

test('a fresh box: only Claude, no technical names, and it says while agents are still being looked up', async () => {
  const entries = [
    { provider: 'claude', label: 'Claude', status: 'ready', enabled: true, models: [{ id: 'claude-opus-5-6' }] },
    { provider: 'claude-claude', label: 'Claude (Claude)', status: 'unavailable', enabled: false },
    ...['codex', 'copilot', 'gemini', 'opencode', 'pi', 'omp'].map((provider) => ({ provider, status: 'loading', enabled: true })),
  ];
  const config = { providers: { claude: { options: { thinking: 'on' } }, 'claude-claude': { extends: 'claude', enabled: false, label: 'Claude (Claude)' } } };
  const client = { config: { get: async () => ({ config }), patch: async () => {} }, providers: { snapshot: async () => ({ entries }) } };
  const section = createConfigSection({ client: async () => client, onBox: true, backup: () => '/data/config-1.json' });
  const first = await section.view('de');
  assert.equal(first.loading, true);
  assert.deepEqual(first.groups[0].rows.map((r) => [r.label, r.description]), [['Claude', '']]);
  for (const e of entries.slice(2)) e.status = 'unavailable';
  await section.action('switch', { key: 'resumeOnStartup', value: true });
  const then = await section.view('de');
  assert.equal(then.loading, undefined);
  const visible = JSON.stringify([then.notice, then.groups.map((g) => [g.title, g.description, g.rows.map((r) => [r.label, r.description])])]);
  for (const technical of ['additionalModels', 'claude-claude', 'daemon', 'Daemon', 'resumeOnStartup', 'config', 'thinking']) assert.ok(!visible.includes(technical), technical);
});

// ---------- The Paseo app on a phone (ADR 0054) ----------
// A pairing link holds the daemon's id and key: whoever has it controls the coding agents. Fake, but shaped like one.
const LINK = 'https://app.paseo.sh/#offer=eyJ2IjoyLCJzZXJ2ZXJJZCI6InRlc3QtZGFlbW9uIiwia2V5IjoiZmFrZS1rZXkifQ';

function phoneSetup({ override = false } = {}) {
  const d = fakeDaemon();
  const lines = [];
  const log = { info: (m) => lines.push(m), warn: (m) => lines.push(m) };
  const offers = [];
  // Like the daemon: a link only while the relay is on; a launch override refuses relay.enabled.
  const pairing = async () => { offers.push(d.config.relay.enabled); return { url: d.config.relay.enabled ? LINK : '', relayEnabled: d.config.relay.enabled }; };
  const patch = d.client.config.patch;
  d.client.config.patch = async (p) => {
    if (override && p.relay) throw new Error('Relay is controlled by a daemon launch override. Remove PASEO_RELAY_ENABLED or the relay CLI flag before changing it here.');
    return patch(p);
  };
  const qr = (text) => ({ size: 21, bits: Buffer.from(text).toString('base64').slice(0, 588) });
  const section = createConfigSection({ client: async () => d.client, log, pairing, qr });
  return { d, section, lines, offers };
}
const OWNER = { lang: 'en', owner: true };
const phoneRows = (v) => v.groups.find((g) => g.id === 'phone').rows.map((r) => r.id);

test('phone: off by default, and opening the section changes nothing', async () => {
  const { d, section, offers } = phoneSetup();
  const v = await section.view('en', { owner: true });
  assert.deepEqual(phoneRows(v), ['phone-access']);
  const access = row(v, 'phone', 'phone-access');
  assert.equal(access.control.value, false);
  assert.match(access.description, /relay\.paseo\.sh/);
  assert.match(access.description, /end-to-end encrypted/);
  assert.match(access.description, /full access to all agents, terminals and files on this box/);
  assert.match(row(await section.view('de', { owner: true }), 'phone', 'phone-access').description, /Ende-zu-Ende-verschlüsselt.*vollen Zugriff auf alle Agents, Terminals und Dateien dieser Box/);
  assert.deepEqual(d.patches, []);
  assert.deepEqual(offers, [], 'no pairing offer without the action');
  // Relay is no longer a read-only row.
  assert.equal(row(v, 'read-only', 'relay'), undefined);
});

test('phone: on through config.patch, the code only on demand, hidden again, off again', async () => {
  const { d, section, lines, offers } = phoneSetup();
  const on = await section.action('phone-access', { value: true }, 'Max', OWNER);
  assert.deepEqual(d.patches, [{ relay: { enabled: true } }]);
  assert.equal(on.message, 'Phone access on');
  assert.deepEqual(phoneRows(on.view), ['phone-access', 'phone-show']);
  assert.match(row(on.view, 'phone', 'phone-access').description, /disconnects every phone at once/);
  assert.equal((await section.view('en', { owner: true })).notice, undefined, 'not an undo step');
  // The normal view, however often: never the link, never an offer fetched.
  for (const lang of ['en', 'de']) assert.ok(!JSON.stringify(await section.view(lang, { owner: true })).includes('offer='));
  assert.deepEqual(offers, []);
  const shown = await section.action('show-code', {}, 'Max', OWNER);
  assert.deepEqual(offers, [true]);
  assert.deepEqual(phoneRows(shown.view), ['phone-access', 'phone-code', 'phone-hide']);
  const code = row(shown.view, 'phone', 'phone-code');
  assert.equal(code.control.kind, 'qr');
  assert.equal(code.control.value, LINK);
  assert.equal(code.control.qr.size, 21);
  assert.match(code.description, /Install the Paseo app/);
  assert.match(code.description, /Copy or open the link/);
  assert.equal(shown.view.loading, undefined);
  // What is logged or echoed carries no link: the message, the log lines, the next plain view.
  assert.equal(shown.message, 'Pairing code shown');
  assert.ok(!JSON.stringify(await section.view('en', { owner: true })).includes(LINK));
  const hidden = await section.action('hide-code', {}, 'Max', OWNER);
  assert.deepEqual(phoneRows(hidden.view), ['phone-access', 'phone-show']);
  assert.ok(!JSON.stringify(hidden).includes(LINK));
  const off = await section.action('phone-access', { value: false }, 'Max', OWNER);
  assert.deepEqual(d.patches.at(-1), { relay: { enabled: false } });
  assert.deepEqual(phoneRows(off.view), ['phone-access']);
  await assert.rejects(section.action('show-code', {}, 'Max', OWNER), (e) => e.status === 409);
  assert.deepEqual(lines, ['paseo config: phone access on', 'paseo config: phone access off']);
  assert.ok(!lines.join('\n').includes(LINK));
});

test('phone: a launch override (PASEO_RELAY_ENABLED) is a plain message, on a box: update first', async () => {
  const { section, lines } = phoneSetup({ override: true });
  await assert.rejects(section.action('phone-access', { value: true }, 'Max', OWNER), (e) => e.status === 409 && /PASEO_RELAY_ENABLED/.test(e.message) && !/launch override/.test(e.message));
  assert.match(lines.at(-1), /refused/);
  const d = fakeDaemon();
  d.client.config.patch = async () => { throw new Error('Relay is controlled by a daemon launch override. Remove PASEO_RELAY_ENABLED or the relay CLI flag before changing it here.'); };
  const box = createConfigSection({ client: async () => d.client, onBox: true, pairing: async () => ({ url: '', relayEnabled: false }), qr: () => ({ size: 21, bits: '' }) });
  await assert.rejects(box.action('phone-access', { value: true }, 'Max', { lang: 'de', owner: true }), (e) => e.status === 409 && e.message === 'Diese Box braucht erst ein Update, dann lässt sich der Zugriff vom Handy hier schalten.');
  await assert.rejects(box.action('phone-access', { value: true }, 'Max', OWNER), (e) => e.message === 'This box needs an update before phone access can be switched here.');
  // Any other error of the daemon stays what it was.
  d.client.config.patch = async () => { throw new Error('daemon gone'); };
  await assert.rejects(box.action('phone-access', { value: true }, 'Max', OWNER), /daemon gone/);
});

test('phone: only the owner switches it on or sees the code; anyone may switch it off', async () => {
  const { d, section, offers } = phoneSetup();
  const guest = { lang: 'en', owner: false };
  const v = await section.view('en', {});
  assert.equal(row(v, 'phone', 'phone-access').control.disabled, true);
  assert.match(row(v, 'phone', 'phone-access').description, /Only the owner/);
  await assert.rejects(section.action('phone-access', { value: true }, 'colleague', guest), (e) => e.status === 403);
  await assert.rejects(section.action('phone-access', { value: true }, 'tool'), (e) => e.status === 403);
  assert.deepEqual(d.patches, []);
  await section.action('phone-access', { value: true }, 'Max', OWNER);
  const seen = await section.view('en', { owner: false });
  assert.deepEqual(phoneRows(seen), ['phone-access'], 'no code button for others');
  assert.equal(row(seen, 'phone', 'phone-access').control.disabled, undefined);
  await assert.rejects(section.action('show-code', {}, 'colleague', guest), (e) => e.status === 403);
  assert.deepEqual(offers, []);
  await section.action('phone-access', { value: false }, 'colleague', guest);
  assert.deepEqual(d.patches.at(-1), { relay: { enabled: false } });
});

test('phone: no pairing given (an older host), no phone group and no phone actions', async () => {
  const { section } = setup();
  assert.ok(!(await section.view('en', { owner: true })).groups.some((g) => g.id === 'phone'));
  await assert.rejects(section.action('phone-access', { value: true }, 'Max', OWNER), (e) => e.status === 404);
});

test('phone access that the owner did not switch on is switched off again', async () => {
  const d = fakeDaemon();
  let mark = false;
  const allowed = { get: () => mark, set: (on) => { mark = on; } };
  const section = createConfigSection({ client: async () => d.client, onBox: true, pairing: async () => ({ url: '' }), allowed });
  assert.equal(await section.closeForeignAccess(), false);
  d.config.relay = { enabled: true }; // an agent: paseo daemon config set
  assert.equal(await section.closeForeignAccess(), true);
  assert.equal(d.config.relay.enabled, false);
  await assert.rejects(section.action('phone-access', { value: true }, 'Mia', { lang: 'en', owner: false }));
  assert.equal(mark, false);
  await section.action('phone-access', { value: true }, 'Max', { lang: 'en', owner: true });
  assert.equal(await section.closeForeignAccess(), false);
  assert.equal(d.config.relay.enabled, true);
  await section.action('phone-access', { value: false }, 'Mia', { lang: 'en', owner: false });
  assert.equal(mark, false);
});
