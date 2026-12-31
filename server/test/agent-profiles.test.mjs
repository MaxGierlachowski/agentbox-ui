// Settings → Agents (ADR 0040): the Hermes profiles of this home with their default model. The list reads each
// profile's own files; the model list of a row is Hermes' model.options of THAT profile (the fake gateway answers
// per profile and refuses a profile it does not serve, so a call that forgets to name it fails); the write goes
// through Hermes' CLI in that profile's home, read back, with undo. Ace's row writes the same file as Settings → Ace.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { listProfiles, profileHome, soulLine, modelOf } from '../src/hermes-profiles.mjs';
import { AdminError, HermesAdmin } from '../src/hermes-admin.mjs';
import { startServer, fakeHermesSchema } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const FAKE_CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers', 'fake-hermes-cli.mjs');
fs.chmodSync(FAKE_CLI, 0o755);

const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const model = (m, p, extra = '') => `model:\n  default: ${m}\n  provider: ${p}\n${extra}`;

/** A Hermes root: the served profile (root), Ace, two bots (one with sessions), a leftover. */
async function hermesRoot(root) {
  write(path.join(root, 'config.yaml'), model('claude-opus-5-6', 'anthropic', '  base_url: https://api.anthropic.com\n'));
  write(path.join(root, 'profiles', 'default-ace', 'config.yaml'), model('claude-sonnet-5-6', 'anthropic'));
  write(path.join(root, 'profiles', 'default-ace', 'SOUL.md'), '# Ace\n\nYou are Ace, the system bot of an Agentbox board.\n');
  write(path.join(root, 'profiles', 'support', 'config.yaml'), model('gpt-6', 'openai'));
  write(path.join(root, 'profiles', 'support', 'profile.yaml'), "description: 'Support specialist: tickets\n  and replies.'\nui_meta:\n  hermes-bots:\n    title: Support\n");
  write(path.join(root, 'profiles', 'research', 'config.yaml'), 'model: some-model\n');
  write(path.join(root, 'profiles', 'research', 'SOUL.md'), 'Digs into questions.\nMore text.\n');
  const db = await fakeHermesSchema(path.join(root, 'profiles', 'research', 'state.db'));
  db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, 0)').run('s1', 'cli', 'x', 1000, 2000);
  db.close();
  write(path.join(root, 'profiles', 'default-mat', 'config.yaml'), 'skills: {}\n');
  write(path.join(root, 'profiles', '.hidden', 'config.yaml'), 'model: x\n');
  // Deleted in Hermes (tombstone), its directory left behind as a shell: not a profile any more.
  write(path.join(root, 'profiles', 'old-bot', 'config.yaml'), 'model: x\n');
  write(path.join(root, 'profiles', '.deleted', 'old-bot'), 'deleted\n');
  // No identity file (a cron heartbeat dir), and an id Hermes does not allow: not profiles either.
  fs.mkdirSync(path.join(root, 'profiles', 'heartbeat', 'cron'), { recursive: true });
  write(path.join(root, 'profiles', 'Upper.Case', 'config.yaml'), 'model: x\n');
  // A profile with only a SOUL.md is one (no model yet).
  write(path.join(root, 'profiles', 'fresh', 'SOUL.md'), 'New one.\n');
  return root;
}

test('the rows: kind, description, model and last session of every profile', async () => {
  const root = await hermesRoot(fs.mkdtempSync(path.join(os.tmpdir(), 'profiles-')));
  const rows = listProfiles(root, { served: 'default', ace: 'default-ace' });
  assert.deepEqual(rows.map((r) => [r.name, r.kind]), [['default', 'main'], ['default-ace', 'ace'], ['research', 'bot'], ['support', 'bot'], ['default-mat', 'unused'], ['fresh', 'unused']]);
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.deepEqual(by.default.model, { model: 'claude-opus-5-6', provider: 'anthropic' });
  assert.deepEqual(by.research.model, { model: 'some-model', provider: null });
  assert.equal(by['default-mat'].model, null);
  assert.equal(by.support.description, 'Support specialist: tickets and replies.');
  assert.equal(by.support.title, 'Support');
  assert.equal(by['default-ace'].description, 'You are Ace, the system bot of an Agentbox board.');
  assert.equal(by.research.description, 'Digs into questions.');
  assert.equal(by.research.lastActive, 2000);
  assert.equal(by.research.sessions, 1);
  assert.equal(profileHome(root, '../etc'), null);
  assert.equal(profileHome(root, 'old-bot'), null);
  assert.equal(by.fresh.model, null);
  assert.equal(profileHome(root, 'support'), path.join(root, 'profiles', 'support'));
  assert.equal(soulLine('# Title\n\n> quote line\n'), 'quote line');
  assert.equal(soulLine('<!-- agentbox:soul -->\n# Who you are\nYou are Ace.\n'), 'You are Ace.');
  assert.equal(modelOf({ model: { model: 'x' } }).model, 'x');
});

test('setModel: provider then model through the CLI, read back, undo restores; no flags by accident', async () => {
  const root = await hermesRoot(fs.mkdtempSync(path.join(os.tmpdir(), 'profiles-')));
  const admin = new HermesAdmin({ bin: FAKE_CLI, homes: () => ({ served: root, own: path.join(root, 'profiles', 'default-ace') }), named: (n) => profileHome(root, n) });
  const r = await admin.setModel('served', { model: 'gpt-6', provider: 'openai' });
  assert.deepEqual(r.before, { model: 'claude-opus-5-6', provider: 'anthropic' });
  assert.deepEqual(r.after, { model: 'gpt-6', provider: 'openai' });
  // Hermes drops the old provider's base_url on a switch.
  assert.equal(YAML.parse(fs.readFileSync(path.join(root, 'config.yaml'), 'utf8')).model.base_url, undefined);
  const back = await admin.undo(r.undo);
  assert.deepEqual(back.after, { model: 'claude-opus-5-6', provider: 'anthropic' });

  // A named profile with no model: the undo takes both keys out again.
  const leftover = await admin.setModel('profile:default-mat', { model: 'claude-opus-5-6', provider: 'anthropic' });
  assert.deepEqual(leftover.after, { model: 'claude-opus-5-6', provider: 'anthropic' });
  await admin.undo(leftover.undo);
  assert.equal(YAML.parse(fs.readFileSync(path.join(root, 'profiles', 'default-mat', 'config.yaml'), 'utf8')).model?.default, undefined);
  assert.equal(YAML.parse(fs.readFileSync(path.join(root, 'profiles', 'default-mat', 'config.yaml'), 'utf8')).model?.provider, undefined);

  // A model without a provider before: the undo takes the provider out.
  const r2 = await admin.setModel('profile:research', { model: 'claude-opus-5-6', provider: 'anthropic' });
  await admin.undo(r2.undo);
  assert.deepEqual(await admin.model('profile:research'), { model: 'some-model', provider: null });

  await assert.rejects(admin.setModel('profile:support', { model: '--force', provider: 'openai' }), AdminError);
  await assert.rejects(admin.setModel('profile:support', { model: 'x', provider: '-p' }), AdminError);
  await assert.rejects(admin.setModel('profile:nope', { model: 'x', provider: 'openai' }), (e) => e.status === 404);
  await assert.rejects(admin.setModel('profile:support', { model: 'refused-model', provider: 'openai' }), (e) => e.status === 502);
});

test('through the server: model.options of each profile names that profile; a write lands in that profile only', async () => {
  let gw;
  const PER = { default: ['claude-opus-5-6'], support: ['gpt-6', 'gpt-6-mini'], 'default-ace': ['claude-sonnet-5-6', 'claude-opus-5-6'], research: ['some-model'] };
  const srv = await startServer({ AGENTBOX_UI_TOKEN: 't0k', AGENTBOX_UI_HERMES_BIN: FAKE_CLI }, {
    home: (dir) => {
      const root = path.join(dir, 'hermes');
      gw = hermesRoot(root).then(() => fakeGateway(root, { handlers: {
        // Like Hermes: the socket is bound to the served profile; a sibling is reached only by naming it.
        'model.options': (p) => {
          const prof = p.profile || 'default';
          if (!PER[prof]) throw Object.assign(new Error(`profile ${prof} is not served`), { code: 4001, data: { reason: 'not_found' } });
          return { model: PER[prof][0], provider: prof === 'support' ? 'openai' : 'anthropic', providers: [{ slug: prof === 'support' ? 'openai' : 'anthropic', name: 'P', authenticated: true, models: PER[prof] }] };
        },
      } }));
    },
  });
  const g = await gw;
  const auth = { authorization: 'Bearer t0k' };
  const api = (url, init = {}) => fetch(`${srv.base}${url}`, { ...init, headers: { ...auth, 'content-type': 'application/json' } }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    for (let i = 0; i < 200; i++) { if ((await api('/api/models')).status === 200) break; await new Promise((r) => setTimeout(r, 25)); }
    const list = await api('/api/hermes/profiles');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.profiles.map((r) => r.name), ['default', 'default-ace', 'research', 'support', 'default-mat', 'fresh']);
    assert.equal(list.body.ace, 'default-ace');
    // The board-tools MCP setup wrote into live profiles only: no config.yaml in the deleted shell or the cron dir.
    assert.equal(fs.readFileSync(path.join(srv.home, 'hermes', 'profiles', 'old-bot', 'config.yaml'), 'utf8'), 'model: x\n');
    assert.equal(fs.existsSync(path.join(srv.home, 'hermes', 'profiles', 'heartbeat', 'config.yaml')), false);

    const support = await api('/api/hermes/profiles/support/models');
    assert.deepEqual(support.body.providers[0].models, ['gpt-6', 'gpt-6-mini']);
    const ace = await api('/api/hermes/profiles/default-ace/models');
    assert.deepEqual(ace.body.providers[0].models, ['claude-sonnet-5-6', 'claude-opus-5-6']);
    const served = await api('/api/hermes/profiles/default/models');
    assert.deepEqual(served.body.providers[0].models, ['claude-opus-5-6']);
    // Every model.options call names the profile it is about (the served one: none).
    const calls = g.calls.filter((c) => c.method === 'model.options').map((c) => c.params.profile ?? null);
    assert.ok(calls.includes('support') && calls.includes('default-ace'));
    assert.ok(g.calls.filter((c) => c.method === 'model.options').every((c) => Object.keys(c.params).every((k) => ['profile', 'explicit_only'].includes(k)) && c.params.explicit_only === true));
    // An unserved profile: the gateway refuses, the row gets a 502 (no picker list, custom id only).
    assert.equal((await api('/api/hermes/profiles/default-mat/models')).status, 502);
    assert.equal((await api('/api/hermes/profiles/..%2Fx/models')).status, 404);
    assert.equal((await api('/api/hermes/profiles/old-bot/model', { method: 'PUT', body: '{"model":"x"}' })).status, 404);
    assert.equal((await api('/api/hermes/profiles/nope/model', { method: 'PUT', body: '{}' })).status, 404);

    // A custom id the list does not show: written into support only.
    const set = await api('/api/hermes/profiles/support/model', { method: 'PUT', body: JSON.stringify({ model: 'gpt-7-preview', provider: 'openai' }) });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.deepEqual(set.body.before, { model: 'gpt-6', provider: 'openai' });
    assert.deepEqual(set.body.after, { model: 'gpt-7-preview', provider: 'openai' });
    assert.deepEqual(set.body.profiles.find((r) => r.name === 'support').model, { model: 'gpt-7-preview', provider: 'openai' });
    assert.deepEqual(set.body.profiles.find((r) => r.name === 'default').model, { model: 'claude-opus-5-6', provider: 'anthropic' });
    // Undo = the before values.
    const undo = await api('/api/hermes/profiles/support/model', { method: 'PUT', body: JSON.stringify(set.body.before) });
    assert.deepEqual(undo.body.after, { model: 'gpt-6', provider: 'openai' });

    // Ace's row: the same value Settings → Ace shows.
    await api('/api/hermes/profiles/default-ace/model', { method: 'PUT', body: JSON.stringify({ model: 'claude-opus-5-6', provider: 'anthropic' }) });
    const settings = await api('/api/settings');
    assert.deepEqual(settings.body.settings.models.systemBot, { model: 'claude-opus-5-6', provider: 'anthropic' });

    const bad = await api('/api/hermes/profiles/support/model', { method: 'PUT', body: JSON.stringify({ model: '--force', provider: 'openai' }) });
    assert.equal(bad.status, 400);
  } finally { await srv.stop(); await g.close(); }
});

const SECRET = 'test-proxy-secret-0123456789abcdef';
test('on a box Ace\'s chats and his work in the background have models of their own: changing one never changes the other', async () => {
  let gw;
  const srv = await startServer({ AGENTBOX_UI_AUTH: 'proxy', AGENTBOX_UI_PROXY_SECRET: SECRET, AGENTBOX_UI_HERMES_BIN: FAKE_CLI }, {
    home: (dir) => { const root = path.join(dir, 'hermes'); gw = hermesRoot(root).then(() => fakeGateway(root)); },
  });
  const g = await gw;
  const call = async (method, url, body) => {
    const r = await fetch(`${srv.base}${url}`, { method, ...(body ? { body: JSON.stringify(body) } : {}), headers: { 'x-agentbox-user': 'owner', 'x-agentbox-proxy-secret': SECRET, 'content-type': 'application/json' } });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const used = () => ['', 'profiles/default-ace', 'profiles/support'].map((p) => modelOf(YAML.parse(fs.readFileSync(path.join(srv.home, 'hermes', p, 'config.yaml'), 'utf8'))).model);
  const pick = (model) => ({ model, provider: 'anthropic' });
  try {
    // Settings → Agents, the chats' row: Ace in the background keeps his.
    const r = await call('PUT', '/api/hermes/profiles/default/model', pick('claude-opus-5-5'));
    assert.deepEqual(r.profiles.slice(0, 2).map((p) => p.model.model), ['claude-opus-5-5', 'claude-sonnet-5-6']);
    assert.deepEqual(used(), ['claude-opus-5-5', 'claude-sonnet-5-6', 'gpt-6']);
    // The settings' copy is his model in the background, never the chats'.
    assert.equal((await call('GET', '/api/settings')).settings.models.systemBot.model, 'claude-sonnet-5-6');
    // Settings → Agents, the background row: the chats keep theirs.
    await call('PUT', '/api/hermes/profiles/default-ace/model', pick('claude-haiku-5-5'));
    assert.deepEqual(used(), ['claude-opus-5-5', 'claude-haiku-5-5', 'gpt-6']);
    // Settings → Ace, the background picker: the chats keep theirs.
    const { settings } = await call('PUT', '/api/settings', { models: { systemBot: pick('claude-sonnet-5-6') } });
    assert.equal(settings.models.systemBot.model, 'claude-sonnet-5-6');
    assert.deepEqual(used(), ['claude-opus-5-5', 'claude-sonnet-5-6', 'gpt-6']);
    // Once more the chats: the settings' copy still says the background's.
    await call('PUT', '/api/hermes/profiles/default/model', pick('claude-fable-5-2'));
    assert.deepEqual(used(), ['claude-fable-5-2', 'claude-sonnet-5-6', 'gpt-6']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'settings.json'), 'utf8')).models.systemBot.model, 'claude-sonnet-5-6');
    // A restart leaves both as they are.
    await srv.restart();
    assert.deepEqual(used(), ['claude-fable-5-2', 'claude-sonnet-5-6', 'gpt-6']);
    const after = await call('GET', '/api/hermes/profiles');
    assert.deepEqual(after.profiles.slice(0, 2).map((p) => p.model.model), ['claude-fable-5-2', 'claude-sonnet-5-6']);
    assert.equal((await call('GET', '/api/settings')).settings.models.systemBot.model, 'claude-sonnet-5-6');
  } finally { await srv.stop(); await g.close(); }
});
