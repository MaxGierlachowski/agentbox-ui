// Regression for the `cwd: .nan` corruption (see eve-handoff research/13-kanban-worker-crash.md):
// Hermes config.yaml starts with `%YAML 1.1`. yaml@2's default resolver then reads that directive
// and uses its YAML-1.1 schema, whose float/null/bool regexes are ambiguous enough that round-
// tripping through `YAML.parseDocument(...).toString()` turns a bare `cwd: .` into `cwd: .nan` and
// reads `x: yes` as the boolean `true` rather than the string `"yes"`. `schema: 'core'` (YAML-1.2
// Core, the same resolver used when no directive is present at all) does not have those regexes and
// round-trips the file unchanged. Always go through `parseHermesYaml`/`parseHermesDoc` for a Hermes
// config.yaml/profile config, never call `YAML.parse`/`YAML.parseDocument` on one directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { parseHermesYaml, parseHermesDoc } from '../src/library/fsutil.mjs';
import { writeHermesServer } from '../src/library/mcp.mjs';

// A real Hermes config.yaml's shape: the %YAML 1.1 directive, a lone-dot cwd, and a plain `yes`/`no`
// value (Hermes' skills/flags toggles use exactly this shape) that must survive edits unchanged.
const CONFIG = `%YAML 1.1
---
# a Hermes profile config
terminal:
  cwd: .
flags:
  x: yes
  y: no
mcp_servers:
  github:
    command: gh-mcp
`;

test('bug as shipped: YAML.parseDocument + the default (1.1) schema turns "cwd: ." into "cwd: .nan" on write', () => {
  const doc = YAML.parseDocument(CONFIG, { keepSourceTokens: true });
  doc.setIn(['mcp_servers', 'github', 'command'], 'gh-mcp-v2'); // any unrelated edit triggers it
  assert.match(doc.toString(), /cwd: \.nan/, 'documents the exact corruption that crashed every Kanban worker (json.dumps(..., allow_nan=False))');
});

test('parseHermesYaml (schema: core) reads the ambiguous scalars as plain strings, matching Hermes\' own loader', () => {
  const data = parseHermesYaml(CONFIG);
  assert.equal(data.terminal.cwd, '.');
  assert.equal(data.flags.x, 'yes');
  assert.equal(data.flags.y, 'no');
  assert.deepEqual(data.mcp_servers.github, { command: 'gh-mcp' });
});

test('parseHermesDoc: the same edit, with schema: core, leaves cwd and flags untouched', () => {
  const doc = parseHermesDoc(CONFIG, { keepSourceTokens: true });
  doc.setIn(['mcp_servers', 'github', 'command'], 'gh-mcp-v2');
  const out = doc.toString();
  assert.doesNotMatch(out, /\.nan/);
  const after = parseHermesYaml(out);
  assert.equal(after.terminal.cwd, '.');
  assert.equal(after.flags.x, 'yes');
  assert.equal(after.flags.y, 'no');
  assert.equal(after.mcp_servers.github.command, 'gh-mcp-v2');
});

test('writeHermesServer: editing one server round-trips every other scalar byte-identical (the real code path that crashed every Kanban worker)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abx-fsutil-'));
  try {
    const file = path.join(dir, 'config.yaml');
    fs.writeFileSync(file, CONFIG);
    writeHermesServer(file, 'github', { command: 'gh-mcp-v2' });
    const out = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(out, /\.nan/, 'no NaN corruption — this is what made json.dumps(allow_nan=False) kill the managed worker');
    const after = parseHermesYaml(out);
    assert.equal(after.mcp_servers.github.command, 'gh-mcp-v2', 'the edited key changed');
    assert.equal(after.terminal.cwd, '.');
    assert.equal(after.flags.x, 'yes');
    assert.equal(after.flags.y, 'no');
    assert.ok(out.includes('# a Hermes profile config'), 'comments stay');
    assert.equal(out.startsWith('%YAML 1.1'), true, 'the directive itself is preserved');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
