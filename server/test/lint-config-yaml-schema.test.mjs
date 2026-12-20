// Lint guard: a Hermes config.yaml starts with `%YAML 1.1`. yaml@2's default (YAML-1.1) schema's
// ambiguous float/bool regexes can turn a round-tripped `cwd: .` into `cwd: .nan` (see
// library/fsutil.mjs's parseHermesYaml/parseHermesDoc doc comment and test/fsutil.test.mjs for the
// full regression). Any src/plugin/bin file that reads/writes a Hermes config.yaml must go through
// those two core-schema helpers, never call `YAML.parse`, `YAML.parseDocument` or `YAML.stringify`
// from the 'yaml' package directly.
//
// Rule: EVERY bare call to those three yaml-package functions outside fsutil.mjs is a violation,
// full stop — not just ones textually near the literal string "config.yaml". A call reached through
// a path variable (`const p = configPath(); YAML.parse(fs.readFileSync(p))`) never mentions that
// literal at all, so a windowed text-proximity check would miss it; banning the call everywhere and
// requiring a documented exception is the only rule that can't be defeated by renaming a variable.
// A genuinely non-config use (parsing pasted text, a SKILL.md frontmatter block, …) is allowed only
// via an explicit ALLOWLIST entry below carrying its own reason — never a silent pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SERVER_DIR = path.join(import.meta.dirname, '..');
// Every directory server-side code can ship from; src/ is the bulk of it, plugins/ and bin/ are
// separate trees that import the same 'yaml' package and are just as capable of a bare call.
const SCAN_DIRS = ['src', 'plugins', 'bin'];
// The only file allowed to call the bare yaml package API at all — it defines the core-schema
// wrappers every other file must use instead.
const EXEMPT = new Set(['src/library/fsutil.mjs']);
// Files allowed one or more bare calls because what they parse is never a Hermes config.yaml —
// each entry's reason is asserted to still describe what's actually there (see the second test).
const ALLOWLIST = {
  'src/library/mcp.mjs':
    'parsePasted() accepts arbitrary user-pasted MCP server config text (JSON/YAML/TOML) for the ' +
    'add-MCP-server UI flow — never a Hermes config.yaml.',
  'src/library/skills.mjs':
    'frontmatter() parses the YAML frontmatter block of a SKILL.md file — never a Hermes config.yaml.',
};
const BARE_YAML_CALL = /\bYAML\.(parse|parseDocument|stringify)\(/;

function walk(dir, base, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(abs, base, out); continue; }
    if (entry.isFile() && entry.name.endsWith('.mjs')) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out;
}

function allMjsFiles(root = SERVER_DIR) {
  const out = [];
  for (const d of SCAN_DIRS) {
    const abs = path.join(root, d);
    if (fs.existsSync(abs)) walk(abs, root, out);
  }
  return out;
}

// Every bare use of the banned yaml-package API in one file's source, as {line, text}: a call
// through the `YAML` namespace, or an import/re-export binding one of the banned functions (the
// bound name is then called bare, which BARE_YAML_CALL cannot see). Aliases (`parse as p`) bind the
// same function, so the imported name is matched, not the local one.
const NAMED_YAML_BINDING = /\b(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]yaml['"]/g;
const BANNED_YAML_NAMES = new Set(['parse', 'parseDocument', 'stringify']);

function findViolationsInSource(source) {
  const hits = [];
  source.split('\n').forEach((line, i) => {
    if (BARE_YAML_CALL.test(line)) hits.push({ line: i + 1, text: line.trim() });
  });
  for (const m of source.matchAll(NAMED_YAML_BINDING)) {
    const imported = m[1].split(',').map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]);
    if (imported.some((name) => BANNED_YAML_NAMES.has(name))) {
      hits.push({ line: source.slice(0, m.index).split('\n').length, text: m[0].replace(/\s+/g, ' ').trim() });
    }
  }
  return hits;
}

// Every non-exempt, non-allowlisted violation under `root`, as "rel:line: text" strings.
function findViolations(root = SERVER_DIR) {
  const violations = [];
  for (const rel of allMjsFiles(root)) {
    if (EXEMPT.has(rel) || ALLOWLIST[rel]) continue;
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const hit of findViolationsInSource(text)) violations.push(`${rel}:${hit.line}: ${hit.text}`);
  }
  return violations;
}

test('no un-allowlisted bare YAML.parse/parseDocument/stringify outside fsutil.mjs', () => {
  const violations = findViolations();
  assert.deepEqual(
    violations, [],
    `use parseHermesYaml/parseHermesDoc from src/library/fsutil.mjs instead (see its doc comment), ` +
    `or add a reasoned ALLOWLIST entry if this genuinely never touches a Hermes config.yaml:\n${violations.join('\n')}`,
  );
});

test('every ALLOWLIST entry still has a bare yaml call (no stale exception masking a real violation)', () => {
  for (const rel of Object.keys(ALLOWLIST)) {
    assert.ok(fs.existsSync(path.join(SERVER_DIR, rel)), `${rel}: allowlisted file no longer exists — remove the entry`);
    const text = fs.readFileSync(path.join(SERVER_DIR, rel), 'utf8');
    assert.ok(BARE_YAML_CALL.test(text), `${rel}: allowlisted but has no bare yaml call anymore — remove the entry`);
  }
});

// Named imports bind the banned functions to bare identifiers (`parse(...)`), which BARE_YAML_CALL
// cannot see, so the import statement itself is the violation.
test('named imports of parse/parseDocument/stringify from yaml are caught outside the exempt file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-yaml-'));
  try {
    const write = (rel, body) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), body);
    };
    write('src/named.mjs', "import { parse, parseDocument, stringify } from 'yaml';\nexport const a = parse;\n");
    write('src/aliased.mjs', "import { parse as readYaml } from 'yaml';\n");
    write('src/multiline.mjs', "import {\n  Document,\n  stringify as dump,\n} from 'yaml';\n");
    write('src/library/fsutil.mjs', "import { parseDocument } from 'yaml';\n");
    write('src/default-only.mjs', "import YAML from 'yaml';\nexport const d = YAML.version;\n");
    write('src/bare-call.mjs', "import YAML from 'yaml';\nexport const x = YAML.parse('a: 1');\n");
    write('src/types-only.mjs', "import { Document, Scalar } from 'yaml';\nexport const t = Document;\n");
    const locs = findViolations(root).map((v) => v.slice(0, v.indexOf(': ')));
    assert.deepEqual(locs.sort(), [
      'src/aliased.mjs:1', 'src/bare-call.mjs:2', 'src/multiline.mjs:1', 'src/named.mjs:1',
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
