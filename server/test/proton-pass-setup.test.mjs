// Who gets the Proton Pass tools (server/plugins/proton-pass/host/setup.mjs, ADR 0058), against a fake Hermes home
// and fake Claude Code / Codex config dirs in a temp dir: the default profile only unless others are chosen, never
// the system bot's profile or the one that answers other boxes, coding agents only on opt-in, and switching off
// (or deselecting) removes exactly what Agentbox wrote; the user's own entries, skills and files stay.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import * as TOML from 'smol-toml';
import { Setup, NAME, SKILL, MCP_SCRIPT } from '../plugins/proton-pass/host/setup.mjs';

const tmps = [];
after(() => { for (const t of tmps) fs.rmSync(t, { recursive: true, force: true }); });
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const yaml = (home) => YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')) || {};

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-pass-setup-'));
  tmps.push(root);
  const hermes = path.join(root, 'hermes');
  const prof = (n) => path.join(hermes, 'profiles', n);
  write(path.join(hermes, 'config.yaml'), '# mine\nmodel: m # keep\nmcp_servers:\n  github:\n    command: npx\n');
  write(path.join(hermes, 'skills', 'my-skill', 'SKILL.md'), 'mine');
  write(path.join(prof('work'), 'config.yaml'), `model: w\nmcp_servers:\n  ${NAME}:\n    command: /opt/my-own-pass-mcp\n`);
  write(path.join(prof('work'), 'skills', SKILL, 'SKILL.md'), 'my own proton skill');
  write(path.join(prof('home'), 'config.yaml'), 'model: h\n');
  write(path.join(prof('ace'), 'config.yaml'), 'model: a\n');
  write(path.join(prof('ace'), 'agentbox-ui-bot.json'), '{}');
  write(path.join(prof('boxes'), 'config.yaml'), 'model: b\n');
  write(path.join(prof('boxes'), 'agentbox-ui-boxes.json'), '{}');
  const claude = path.join(root, 'claude');
  write(path.join(claude, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { mine: { command: 'my-mcp' } } }, null, 2));
  const codex = path.join(root, 'codex');
  write(path.join(codex, 'config.toml'), '# my codex\nmodel = "x"\n\n[mcp_servers.mine]\ncommand = "my-mcp"\n');
  const targets = [
    { id: 'claude:work', kind: 'claude', label: 'Claude Code (work)', provider: 'work', root: claude, skillsDir: path.join(claude, 'skills'), mcpFile: path.join(claude, '.claude.json'), mcpFormat: 'claude-json', writable: true },
    { id: 'codex:main', kind: 'codex', label: 'Codex', provider: 'main', root: codex, skillsDir: path.join(codex, 'skills'), mcpFile: path.join(codex, 'config.toml'), mcpFormat: 'codex-toml', writable: true },
  ];
  const data = path.join(root, 'data');
  let reloads = 0;
  const make = (o = {}) => new Setup({ hermesHome: hermes, stateFile: path.join(data, 'managed.json'), toolsFile: path.join(data, 'tools.json'), targets: () => targets, reloadMcp: () => { reloads++; }, ...o });
  return { root, hermes, prof, claude, codex, make, reloads: () => reloads };
}

test('default: only the default profile, never the bot or boxes profile even when named', () => {
  const w = world();
  const s = w.make({ profiles: [] });
  s.ensure();
  const e = yaml(w.hermes).mcp_servers;
  assert.equal(e.github.command, 'npx', 'the user\'s entry stays');
  assert.equal(e[NAME].command, process.execPath);
  assert.deepEqual(e[NAME].args, [MCP_SCRIPT]);
  assert.equal(e[NAME].env.AGENTBOX_PASS_CLIENT, 'hermes:default');
  assert.ok(!JSON.stringify(e[NAME]).includes('pst_'), 'no Proton token in a config file');
  assert.ok(fs.existsSync(path.join(w.hermes, 'skills', SKILL, 'SKILL.md')));
  assert.match(fs.readFileSync(path.join(w.hermes, 'config.yaml'), 'utf8'), /# mine\nmodel: m # keep/);
  for (const p of ['home', 'ace', 'boxes']) assert.equal(yaml(w.prof(p)).mcp_servers, undefined, p);
  assert.equal(w.reloads(), 1);

  const named = w.make({ profiles: ['default', 'home', 'ace', 'boxes'] });
  named.ensure();
  assert.ok(yaml(w.prof('home')).mcp_servers[NAME]);
  assert.equal(yaml(w.prof('ace')).mcp_servers, undefined, 'never the system bot');
  assert.equal(yaml(w.prof('boxes')).mcp_servers, undefined, 'never the profile that answers other boxes');
  assert.ok(!fs.existsSync(path.join(w.prof('ace'), 'skills', SKILL)));
});

test('a profile that already has its own entry and skill keeps them, reported as the user\'s', () => {
  const w = world();
  const s = w.make({ profiles: ['work'] });
  const st = s.ensure();
  const mine = [...st.values()].find((x) => x.label === 'work');
  assert.match(mine.mcp.detail, /yours/);
  assert.match(mine.skill.detail, /yours/);
  assert.equal(yaml(w.prof('work')).mcp_servers[NAME].command, '/opt/my-own-pass-mcp');
  assert.equal(fs.readFileSync(path.join(w.prof('work'), 'skills', SKILL, 'SKILL.md'), 'utf8'), 'my own proton skill');
  s.undoAll();
  assert.equal(yaml(w.prof('work')).mcp_servers[NAME].command, '/opt/my-own-pass-mcp', 'undo leaves the user\'s own entry');
  assert.equal(fs.readFileSync(path.join(w.prof('work'), 'skills', SKILL, 'SKILL.md'), 'utf8'), 'my own proton skill');
});

test('coding agents only with the switch; undo leaves the user\'s other servers and settings', () => {
  const w = world();
  const off = w.make({ codingAgents: false });
  off.ensure();
  assert.equal(JSON.parse(fs.readFileSync(path.join(w.claude, '.claude.json'), 'utf8')).mcpServers[NAME], undefined);
  assert.equal(TOML.parse(fs.readFileSync(path.join(w.codex, 'config.toml'), 'utf8')).mcp_servers[NAME], undefined);

  const on = w.make({ codingAgents: true });
  on.ensure();
  const cj = JSON.parse(fs.readFileSync(path.join(w.claude, '.claude.json'), 'utf8'));
  assert.equal(cj.theme, 'dark');
  assert.equal(cj.mcpServers.mine.command, 'my-mcp');
  assert.equal(cj.mcpServers[NAME].env.AGENTBOX_PASS_CLIENT, 'claude:work');
  const ct = TOML.parse(fs.readFileSync(path.join(w.codex, 'config.toml'), 'utf8'));
  assert.equal(ct.mcp_servers[NAME].env.AGENTBOX_PASS_CLIENT, 'codex:main');
  assert.ok(fs.existsSync(path.join(w.claude, 'skills', SKILL)));
  assert.ok(fs.existsSync(path.join(w.claude, '.claude.json.bak')), 'a backup before the first change');

  // The switch off again: exactly ours goes.
  const again = w.make({ codingAgents: false });
  again.ensure();
  const cj2 = JSON.parse(fs.readFileSync(path.join(w.claude, '.claude.json'), 'utf8'));
  assert.deepEqual(cj2, { theme: 'dark', mcpServers: { mine: { command: 'my-mcp' } } });
  const toml = fs.readFileSync(path.join(w.codex, 'config.toml'), 'utf8');
  assert.match(toml, /# my codex/);
  assert.deepEqual(Object.keys(TOML.parse(toml).mcp_servers), ['mine']);
  assert.ok(!fs.existsSync(path.join(w.claude, 'skills', SKILL)));
  // Hermes untouched by that
  assert.ok(yaml(w.hermes).mcp_servers[NAME]);
});

test('switched off: everything of ours goes, the user\'s entries, skills and a hand-edited copy stay', () => {
  const w = world();
  const s = w.make({ profiles: ['default', 'home'], codingAgents: true });
  s.ensure();
  // The user edits our skill in "home" by hand: it is theirs now.
  write(path.join(w.prof('home'), 'skills', SKILL, 'SKILL.md'), 'edited by me');
  s.ensure();
  const before = w.reloads();
  const kept = s.undoAll();
  assert.ok(w.reloads() > before, 'Hermes reloads its MCP servers');
  assert.deepEqual(yaml(w.hermes).mcp_servers, { github: { command: 'npx' } });
  assert.ok(fs.existsSync(path.join(w.hermes, 'skills', 'my-skill')));
  assert.ok(!fs.existsSync(path.join(w.hermes, 'skills', SKILL)));
  assert.equal(fs.readFileSync(path.join(w.prof('home'), 'skills', SKILL, 'SKILL.md'), 'utf8'), 'edited by me');
  assert.ok(kept.some((k) => /skill proton-pass/.test(k)));
  assert.equal(yaml(w.prof('home')).mcp_servers?.[NAME], undefined);
  assert.equal(yaml(w.prof('work')).mcp_servers[NAME].command, '/opt/my-own-pass-mcp');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.claude, '.claude.json'), 'utf8')).mcpServers, { mine: { command: 'my-mcp' } });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.root, 'data', 'managed.json'), 'utf8')).places, {});
});

test('deselecting a profile removes ours there; an entry changed by hand becomes the user\'s', () => {
  const w = world();
  w.make({ profiles: ['default', 'home'] }).ensure();
  // In default the user changes our entry by hand.
  const f = path.join(w.hermes, 'config.yaml');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/AGENTBOX_PASS_CLIENT: hermes:default/, 'AGENTBOX_PASS_CLIENT: me'));
  const s = w.make({ profiles: ['work'] });
  s.ensure();
  assert.equal(yaml(w.prof('home')).mcp_servers?.[NAME], undefined, 'deselected: ours removed');
  assert.equal(yaml(w.hermes).mcp_servers[NAME].env.AGENTBOX_PASS_CLIENT, 'me', 'hand-edited: kept');
});
