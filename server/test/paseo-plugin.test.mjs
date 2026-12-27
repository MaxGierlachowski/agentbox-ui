// The bundled Paseo plugin end to end (ADR 0033), against a real backend with a temp home and a fake Hermes
// state. Paseo's client package counts as not installed (test/helpers/no-paseo-hook.mjs).
// Off (the default): nothing of Paseo loads, no connection, /api/paseo/* is 404, no card / inbox / push field
// names it. Switched on at runtime: its source, the older paths and its Hermes setup; switched off again:
// all of it gone, without a restart.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, freePort } from './helpers/server.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers', 'no-paseo-hook.mjs');
const TOKEN = 'test-board-token-0123456789';
const auth = { Authorization: `Bearer ${TOKEN}` };
const CONSENT = ['host.agents', 'host.limits', 'host.library', 'host.hermes'];
let srv;
let deadPort;
const req = async (method, p, body) => {
  const res = await fetch(srv.base + p, { method, headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
};
const loads = () => srv.log().split('\n').filter((l) => l.startsWith('PASEO-LOAD'));
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); } };

before(async () => {
  deadPort = await freePort();
  srv = await startServer({
    AGENTBOX_UI_TOKEN: TOKEN,
    AGENTBOX_UI_PASEO: '', // not forced off: the plugin's own switch decides
    NODE_OPTIONS: `--import=${HOOK}`,
  }, {
    sessions: [{ id: 's1', title: 'Fix the build', messages: [{ role: 'user', content: 'fix it' }, { role: 'assistant', content: 'on it' }] }],
    // A bot profile without a config.yaml yet (a SOUL.md makes it a profile for Hermes): the setup writes one.
    home: (tmp) => { fs.mkdirSync(path.join(tmp, 'hermes', 'profiles', 'bot'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'hermes', 'profiles', 'bot', 'SOUL.md'), 'A bot.\n'); },
  });
});
after(async () => { await srv?.stop(); });

test('off by default: no Paseo module, no routes, no Paseo fields', async () => {
  const plugins = (await req('GET', '/api/plugins')).json.plugins;
  const p = plugins.find((x) => x.id === 'paseo');
  assert.equal(p.enabled, false);
  assert.equal(p.state, 'off');
  assert.ok(p.consentNote, 'the consent dialog says what switching it on changes');
  for (const [m, u] of [['GET', '/api/paseo/agents'], ['GET', '/api/paseo/agents/00000000-0000-0000-0000-000000000000/timeline'], ['GET', '/api/sessions/s1/paseo'], ['POST', '/api/paseo/agents/00000000-0000-0000-0000-000000000000/permissions/r1']]) {
    assert.equal((await req(m, u, m === 'POST' ? { decision: 'allow' } : null)).status, 404, `${m} ${u}`);
  }
  const agents = (await req('GET', '/api/sessions/s1/agents')).json;
  assert.deepEqual(agents, { agents: [], sources: [] });
  assert.equal((await req('GET', '/api/agents/00000000-0000-0000-0000-000000000000/timeline')).status, 404);
  const inbox = (await req('GET', '/api/inbox')).json;
  assert.deepEqual(inbox.agentSources, []);
  const card = (await req('GET', '/api/sessions')).json;
  const text = JSON.stringify([card, inbox, agents]);
  assert.doesNotMatch(text, /paseo/i);
  assert.deepEqual(loads(), [], 'nothing of the plugin\'s host part, no Paseo package');
  assert.doesNotMatch(srv.log(), /paseo/i);
  assert.ok(!fs.existsSync(path.join(srv.home, 'data', 'plugins', 'paseo', 'managed.json')));
  assert.doesNotMatch(fs.readFileSync(path.join(srv.home, 'hermes', 'config.yaml'), 'utf8'), /^\s+paseo:/m);
});

test('switched on at runtime: source, older paths, settings checks and the Hermes setup; off again: all gone', async () => {
  // A paseo-mcp launcher that exists (never run here: the source talks to a daemon that is not there).
  const launcher = path.join(srv.home, 'bin', 'paseo-mcp');
  fs.mkdirSync(path.dirname(launcher), { recursive: true });
  fs.writeFileSync(launcher, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const needs = await req('PUT', '/api/plugins/paseo', { enabled: true });
  assert.equal(needs.status, 409, 'switching on asks for consent first');
  const on = await req('PUT', '/api/plugins/paseo', { enabled: true, consent: CONSENT, settings: { source: 'daemon', daemonUrl: `ws://127.0.0.1:${deadPort}/ws`, mcpCommand: launcher } });
  assert.equal(on.status, 200, on.text);
  const info = on.json.plugin || on.json;
  assert.equal(info.enabled, true);
  const ids = info.checks.map((c) => c.id);
  for (const id of ['daemon', 'paseo-mcp', 'paseo-multi-account']) assert.ok(ids.includes(id), ids.join(','));
  const daemon = info.checks.find((c) => c.id === 'daemon');
  assert.deepEqual([daemon.state, daemon.detail], ['pending', 'Connecting …'], 'in the first minute nothing is wrong yet');
  assert.ok(info.checks.every((c) => c.state !== 'error'));

  const agents = (await req('GET', '/api/sessions/s1/agents')).json;
  assert.deepEqual(agents.sources.map((s) => [s.id, s.label, s.connected]), [['paseo', 'Paseo', false]]);
  assert.equal((await req('GET', '/api/inbox')).json.agentSources[0].id, 'paseo');
  // The paths of older clients answer again, as the generic routes.
  const legacy = await req('GET', '/api/sessions/s1/paseo');
  assert.equal(legacy.status, 200);
  assert.equal(legacy.json.connected, false);
  assert.equal((await req('GET', '/api/paseo/agents')).status, 200);
  // Paseo's client is missing on this machine: the plugin reports it, the backend runs on.
  assert.ok(await until(() => loads().some((l) => l.includes('@getpaseo/client'))));
  assert.ok(loads().some((l) => l.includes('/plugins/paseo/host/source.mjs')));
  const status = (await req('GET', '/api/plugins')).json.plugins.find((x) => x.id === 'paseo');
  assert.deepEqual([status.state, status.message], ['starting', 'Connecting …']);
  assert.ok(status.tech, 'the reason is there for "Details"');

  // Hermes setup in every profile (the bridge needs the hermes CLI, which is off in tests: reported).
  for (const home of [path.join(srv.home, 'hermes'), path.join(srv.home, 'hermes', 'profiles', 'bot')]) {
    const cfg = fs.readFileSync(path.join(home, 'config.yaml'), 'utf8');
    assert.match(cfg, /\n {2}paseo:\n {4}command: .*bin\/paseo-mcp/);
    assert.ok(fs.existsSync(path.join(home, 'skills', 'paseo-orchestration', 'SKILL.md')));
  }
  const bridge = status.checks.find((c) => c.id.startsWith('bridge:'));
  assert.equal(bridge.state, 'pending');
  assert.match(bridge.tech, /agent CLI/);

  // Off again, no restart: no source, 404, and its own Hermes entries removed.
  const off = await req('PUT', '/api/plugins/paseo', { enabled: false });
  assert.equal(off.status, 200);
  assert.deepEqual((await req('GET', '/api/sessions/s1/agents')).json, { agents: [], sources: [] });
  assert.equal((await req('GET', '/api/sessions/s1/paseo')).status, 404);
  assert.equal((await req('GET', '/api/paseo/agents')).status, 404);
  assert.deepEqual((await req('GET', '/api/inbox')).json.agentSources, []);
  for (const home of [path.join(srv.home, 'hermes'), path.join(srv.home, 'hermes', 'profiles', 'bot')]) {
    assert.doesNotMatch(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8'), /^\s+paseo:|hermes-paseo-bridge/m);
    assert.ok(!fs.existsSync(path.join(home, 'skills', 'paseo-orchestration')));
  }
});
