// Proton Pass ships switched off (ADR 0058): on a fresh box and after an update of a box that ran before it,
// the real backend (as on a box: proxy auth, so Paseo is switched on from the start) leaves it off. While off it
// writes no MCP entry and no skill anywhere in the home (Hermes, Claude Code, Codex), keeps no files of its own,
// opens no port besides the backend's own and downloads nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './helpers/server.mjs';

// The checkout's own path may name the plugin (a branch called so): it does not count as a trace.
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const SECRET = 'test-proxy-secret-proton-pass-off-0123';
const headers = { 'X-Agentbox-User': 'owner', 'X-Agentbox-Proxy-Secret': SECRET, 'Content-Type': 'application/json' };
const env = { AGENTBOX_UI_AUTH: 'proxy', AGENTBOX_UI_PROXY_SECRET: SECRET };

/** A home as on a box: Hermes with an entry of the user's, Claude Code and Codex with their own configs. */
function boxHome(dir) {
  fs.mkdirSync(path.join(dir, 'hermes', 'skills', 'mine'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'hermes', 'config.yaml'), 'model: m\nmcp_servers:\n  mine:\n    command: my-mcp\n');
  fs.mkdirSync(path.join(dir, '.claude', 'skills'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ mcpServers: { mine: { command: 'my-mcp' } } }));
  fs.mkdirSync(path.join(dir, '.codex', 'skills'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.codex', 'config.toml'), '[mcp_servers.mine]\ncommand = "my-mcp"\n');
}

/** Every file and directory below `dir` whose name or content names the plugin (its own config entry aside). */
function traces(dir, skip) {
  const hits = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (skip.includes(p)) continue;
      if (/proton|pass-cli/i.test(e.name)) hits.push(p);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && fs.statSync(p).size < 5_000_000 && /proton-pass|pass-cli|PROTON_PASS/.test(fs.readFileSync(p, 'latin1').split(REPO).join(''))) hits.push(p);
    }
  };
  walk(dir);
  return hits;
}

/** TCP ports the process listening on `port` listens on (Linux `ss`); null where `ss` is missing. */
function listening(port) {
  let out;
  try { out = execFileSync('ss', ['-ltnpH'], { encoding: 'utf8' }); } catch { return null; }
  const pidOf = (line) => /pid=(\d+)/.exec(line)?.[1];
  const lines = out.split('\n').filter(Boolean);
  const pid = pidOf(lines.find((l) => new RegExp(`:${port}\\s`).test(l)) || '');
  if (!pid) return null;
  return lines.filter((l) => pidOf(l) === pid).map((l) => Number(/:(\d+)\s/.exec(l)?.[1])).sort();
}

async function checkOff(srv) {
  const api = async (p) => { const r = await fetch(srv.base + p, { headers }); return { status: r.status, data: await r.json() }; };
  // Paseo is switched on from the start on a box: wait for it, so the start-up has run.
  for (let i = 0; i < 200; i++) {
    const r = await api('/api/plugins');
    if (r.data.plugins?.find((p) => p.id === 'paseo')?.enabled) break;
    await new Promise((res) => setTimeout(res, 50));
  }
  const all = (await api('/api/plugins')).data.plugins;
  assert.equal(all.find((p) => p.id === 'paseo')?.enabled, true, 'the box switched Paseo on from the start');
  const pp = all.find((p) => p.id === 'proton-pass');
  assert.ok(pp, 'Proton Pass is bundled');
  assert.equal(pp.enabled, false);
  assert.deepEqual(pp.granted, []);
  const one = await api('/api/plugins/proton-pass');
  assert.equal(one.data.enabled, false);
  assert.ok(!one.data.checks?.length, 'no checks run while off');

  // Nothing of it on disk: no MCP entry, no skill, no state, no downloaded pass-cli.
  const config = path.join(srv.dataDir, 'plugins', 'config.json');
  assert.deepEqual(traces(srv.home, [path.join(srv.home, 'ui'), config]), []);
  assert.equal(fs.existsSync(path.join(srv.dataDir, 'plugins', 'proton-pass')), false);
  const entry = JSON.parse(fs.readFileSync(config, 'utf8')).plugins['proton-pass'];
  assert.ok(!entry?.enabled && !entry?.granted?.length, JSON.stringify(entry));
  assert.doesNotMatch(srv.log().split(REPO).join(''), /proton|pass-cli/i);

  // No port of its own: the backend listens on its port only (where `ss` can tell).
  const ports = listening(srv.port);
  if (ports) assert.deepEqual(ports, [srv.port]);
}

test('fresh box: Proton Pass is off and leaves no trace', async () => {
  const srv = await startServer(env, { home: boxHome });
  try { await checkOff(srv); } finally { await srv.stop(); }
});

test('update of a box that ran before the plugin: still off, the other plugins as they were', async () => {
  // The plugin config of a box from before: Paseo on, the example plugin switched off by the owner.
  const before = { plugins: { paseo: { enabled: true, granted: ['host.paseo', 'host.library', 'host.hermes'], settings: {}, hosts: {} }, example: { enabled: false, granted: [], settings: {}, hosts: {} } } };
  const srv = await startServer(env, { home: boxHome, data: { 'plugins/config.json': before } });
  try {
    await checkOff(srv);
    // A second start (the update's restart) changes nothing.
    await srv.restart();
    await checkOff(srv);
    const after = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'plugins', 'config.json'), 'utf8')).plugins;
    assert.equal(after.example.enabled, false);
  } finally { await srv.stop(); }
});
