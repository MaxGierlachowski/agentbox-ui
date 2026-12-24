// The Paseo plugin's Hermes setup (server/plugins/paseo/host/hermes-setup.mjs, ADR 0033) against a fake Hermes
// home with several profiles in a temp dir: entries are added and marked as its own, a profile created later
// gets them too, switching off removes only its own, and what the user had before stays (only reported).
// The hermes CLI is faked (it only creates the plugin folder and enables it, like `hermes plugins install`).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { BRIDGE, HermesSetup, MCP_NAME, SKILL, SKILL_DIR, dirHash, mcpEntry } from '../plugins/paseo/host/hermes-setup.mjs';

const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const conf = (home) => YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')) || {};

function world({ userEntries = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-hermes-setup-'));
  const hermes = path.join(root, 'hermes');
  const work = path.join(hermes, 'profiles', 'work');
  write(path.join(hermes, 'config.yaml'), '# my Hermes config\nmodel: m # keep me\nmcp_servers:\n  github:\n    command: npx\n');
  write(path.join(work, 'config.yaml'), 'model: other\n');
  if (userEntries) {
    // Set up by hand before (as on a machine that used Paseo before the plugin): the user's, never removed.
    write(path.join(work, 'config.yaml'), `model: other\nmcp_servers:\n  ${MCP_NAME}:\n    command: /opt/my-paseo-mcp\nplugins:\n  enabled: [${BRIDGE}]\n  entries:\n    ${BRIDGE}:\n      allow_gateway_injection: true\n`);
    fs.mkdirSync(path.join(work, 'plugins', BRIDGE), { recursive: true });
  }
  const calls = [];
  // `hermes plugins install|enable|remove` for one home.
  const run = async (_bin, home, args) => {
    calls.push([path.relative(hermes, home) || '.', ...args]);
    const file = path.join(home, 'config.yaml');
    const doc = YAML.parseDocument(fs.readFileSync(file, 'utf8'));
    const enabled = (doc.getIn(['plugins', 'enabled'])?.toJSON?.() || []).filter((x) => x !== BRIDGE);
    if (args[1] === 'remove') { fs.rmSync(path.join(home, 'plugins', BRIDGE), { recursive: true, force: true }); doc.setIn(['plugins', 'enabled'], enabled); }
    else { fs.mkdirSync(path.join(home, 'plugins', BRIDGE), { recursive: true }); doc.setIn(['plugins', 'enabled'], [...enabled, BRIDGE]); }
    fs.writeFileSync(file, doc.toString());
    return 'ok';
  };
  const make = (o = {}) => new HermesSetup({
    hermesHome: hermes, stateFile: path.join(root, 'data', 'plugins', 'paseo', 'managed.json'), hermesBin: 'hermes',
    launcher: '/home/u/.local/bin/paseo-mcp', paseoHome: '/home/u/.paseo', run, reloadMcp: () => { reloads++; }, ...o,
  });
  let reloads = 0;
  return { root, hermes, work, calls, make, reloads: () => reloads };
}

/** ensure() until the background installs are done. */
async function settle(s) {
  s.ensure();
  while (s.busy.size) await Promise.all([...s.busy.values()]);
  return s.ensure();
}

test('on: every profile gets mcp_servers.paseo, the bridge with gateway injection and the skill; backups first; idempotent', async () => {
  const w = world();
  const s = w.make();
  const st = await settle(s);
  for (const home of [w.hermes, w.work]) {
    const c = conf(home);
    assert.deepEqual(c.mcp_servers[MCP_NAME], mcpEntry({ launcher: '/home/u/.local/bin/paseo-mcp', paseoHome: '/home/u/.paseo' }));
    assert.deepEqual(c.mcp_servers[MCP_NAME].env, { PASEO_HOME: '/home/u/.paseo' });
    assert.ok(c.plugins.enabled.includes(BRIDGE));
    assert.equal(c.plugins.entries[BRIDGE].allow_gateway_injection, true);
    assert.equal(dirHash(path.join(home, 'skills', SKILL)), dirHash(SKILL_DIR));
    assert.ok(fs.existsSync(path.join(home, 'config.yaml.bak')), 'config.yaml.bak before the first write');
    assert.deepEqual(['mcp', 'bridge', 'skill'].map((k) => st.get(home)[k].state), ['ok', 'ok', 'ok']);
  }
  // Comments and other servers stay; the backup is the file as it was.
  const text = fs.readFileSync(path.join(w.hermes, 'config.yaml'), 'utf8');
  assert.match(text, /# my Hermes config/);
  assert.match(text, /model: m # keep me/);
  assert.equal(conf(w.hermes).mcp_servers.github.command, 'npx');
  assert.equal(fs.readFileSync(path.join(w.hermes, 'config.yaml.bak'), 'utf8'), '# my Hermes config\nmodel: m # keep me\nmcp_servers:\n  github:\n    command: npx\n');
  assert.equal(w.calls.filter((c) => c[2] === 'install').length, 2);
  assert.ok(w.reloads() >= 1, 'Hermes is asked to load the new MCP server');
  // Again: nothing written, nothing installed.
  const before = fs.readFileSync(path.join(w.work, 'config.yaml'), 'utf8');
  const n = w.calls.length;
  await settle(s);
  assert.equal(fs.readFileSync(path.join(w.work, 'config.yaml'), 'utf8'), before);
  assert.equal(w.calls.length, n);
});

test('a profile created later gets it on the next look; only chosen profiles are touched, deselected ones undone', async () => {
  const w = world();
  const s = w.make();
  await settle(s);
  const bot = path.join(w.hermes, 'profiles', 'bot');
  write(path.join(bot, 'config.yaml'), 'model: x\n');
  await settle(s);
  assert.ok(conf(bot).mcp_servers[MCP_NAME]);
  assert.ok(fs.existsSync(path.join(bot, 'skills', SKILL)));

  // Only "work" chosen: default and bot lose what the plugin set up there.
  const only = w.make({ profiles: ['work'] });
  await settle(only);
  assert.ok(conf(w.work).mcp_servers[MCP_NAME]);
  assert.equal(conf(bot).mcp_servers?.[MCP_NAME], undefined);
  assert.equal(conf(w.hermes).mcp_servers[MCP_NAME], undefined);
  assert.equal(conf(w.hermes).mcp_servers.github.command, 'npx');
  assert.ok(!fs.existsSync(path.join(w.hermes, 'skills', SKILL)));
});

test('off: exactly its own entries go; a changed skill or entry is the user\'s and stays', async () => {
  const w = world();
  const s = w.make();
  await settle(s);
  // The user edits the skill in "work": from then on it is theirs.
  fs.appendFileSync(path.join(w.work, 'skills', SKILL, 'SKILL.md'), '\nMy own rule.\n');
  await settle(s);
  const kept = s.undoAll();
  while (w.calls.at(-1)?.[2] !== 'remove' || w.calls.filter((c) => c[2] === 'remove').length < 2) await new Promise((r) => setTimeout(r, 5));
  for (const home of [w.hermes, w.work]) {
    const c = conf(home);
    assert.equal(c.mcp_servers?.[MCP_NAME], undefined);
    assert.equal(c.plugins?.entries?.[BRIDGE], undefined);
    assert.ok(!(c.plugins?.enabled || []).includes(BRIDGE));
  }
  assert.ok(!fs.existsSync(path.join(w.hermes, 'skills', SKILL)));
  assert.ok(fs.existsSync(path.join(w.work, 'skills', SKILL)), 'a skill changed by hand stays');
  assert.deepEqual(kept, [`work: skill ${SKILL}`]);
  assert.equal(conf(w.hermes).mcp_servers.github.command, 'npx');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.root, 'data', 'plugins', 'paseo', 'managed.json'), 'utf8')).homes, {});
});

test('entries the user made by hand are adopted, never changed or removed; switching off only reports them', async () => {
  const w = world({ userEntries: true });
  const s = w.make();
  const st = await settle(s);
  const c = conf(w.work);
  assert.equal(c.mcp_servers[MCP_NAME].command, '/opt/my-paseo-mcp', 'the user\'s own entry is left as it is');
  assert.match(st.get(w.work).mcp.detail, /yours/);
  assert.match(st.get(w.work).bridge.detail, /yours/);
  assert.ok(!w.calls.some((x) => x[0] === 'profiles/work'), 'no install where the bridge is there');
  const kept = s.undoAll();
  const after = conf(w.work);
  assert.equal(after.mcp_servers[MCP_NAME].command, '/opt/my-paseo-mcp');
  assert.ok(after.plugins.enabled.includes(BRIDGE));
  assert.equal(after.plugins.entries[BRIDGE].allow_gateway_injection, true);
  assert.ok(fs.existsSync(path.join(w.work, 'plugins', BRIDGE)));
  assert.ok(!w.calls.some((x) => x[0] === 'profiles/work' && x[2] === 'remove'));
  assert.ok(kept.some((k) => k.startsWith('work:') && k.includes(`mcp_servers.${MCP_NAME}`) && k.includes(BRIDGE)), kept.join(' | '));
});

test('without the hermes CLI the bridge is reported, not installed; the rest is still set up', async () => {
  const w = world();
  const s = w.make({ hermesBin: '' });
  const st = await settle(s);
  assert.equal(st.get(w.hermes).bridge.state, 'error');
  assert.match(st.get(w.hermes).bridge.detail, /agent CLI/);
  assert.equal(st.get(w.hermes).mcp.state, 'ok');
  assert.equal(w.calls.length, 0);
});

test('skill disabled in Hermes (skills.disabled): reported neutral, not "ok", and left untouched on disk', async () => {
  const w = world();
  const s = w.make();
  await settle(s);
  // The skill was disabled in Hermes itself (by anyone), same files, same hash: still "ours", just off.
  const file = path.join(w.hermes, 'config.yaml');
  const doc = YAML.parseDocument(fs.readFileSync(file, 'utf8'));
  doc.setIn(['skills', 'disabled'], [SKILL]);
  fs.writeFileSync(file, doc.toString());
  const st = await settle(s);
  assert.equal(st.get(w.hermes).skill.state, 'warn');
  assert.match(st.get(w.hermes).skill.detail, /disabled in the configuration/);
  // Untouched: still on disk, hash unchanged, nothing reinstalled or removed.
  assert.equal(dirHash(path.join(w.hermes, 'skills', SKILL)), dirHash(SKILL_DIR));
  // An unaffected profile (no skills.disabled entry) still reports ok.
  assert.equal(st.get(w.work).skill.state, 'ok');
});

test('a system bot\'s profile is never set up, even when named; what came before 0.11.2 is undone (0.11.2)', async () => {
  const w = world();
  const ace = path.join(w.hermes, 'profiles', 'default-ace');
  write(path.join(ace, 'config.yaml'), 'model: m\n');
  // Before 0.11.2 the setup did not know bot profiles: everything went in.
  const before = w.make();
  await settle(before);
  assert.ok(fs.existsSync(path.join(ace, 'skills', SKILL, 'SKILL.md')), 'precondition: 0.11.1 put the skill there');
  // The profile becomes Ace's (agentbox-ui-bot.json, ADR 0035).
  write(path.join(ace, 'agentbox-ui-bot.json'), '{}\n');
  const s = w.make({ profiles: ['default', 'default-ace'] });
  const st = await settle(s);
  assert.ok(!fs.existsSync(path.join(ace, 'skills', SKILL)), 'the skill is gone from the bot profile');
  assert.equal(conf(ace).mcp_servers?.[MCP_NAME], undefined);
  assert.ok(!st.has(ace));
  assert.equal(s.homes().find((h) => h.home === ace).chosen, false);
  assert.ok(fs.existsSync(path.join(w.hermes, 'skills', SKILL, 'SKILL.md')), 'the served profile keeps it');
  // A fresh bot profile never gets it.
  const mat2 = path.join(w.hermes, 'profiles', 'work-ace');
  write(path.join(mat2, 'config.yaml'), 'model: m\n');
  write(path.join(mat2, 'agentbox-ui-bot.json'), '{}\n');
  await settle(w.make());
  assert.ok(!fs.existsSync(path.join(mat2, 'skills', SKILL)));
  assert.equal(conf(mat2).mcp_servers?.[MCP_NAME], undefined);
});
