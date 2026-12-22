#!/usr/bin/env node
// A stand-in for Hermes' CLI in tests: `config set <key> <value>`, `config unset <key>` and `plugins enable <name>` on
// $HERMES_HOME/config.yaml, like `hermes config set` does (a provider switch drops the old provider's base_url and
// api_mode). Every call is appended to $HERMES_HOME/cli-calls.log. A model id "refused-model" fails like Hermes
// refusing a value.
// `profile create|describe|rename|export|delete|import` act on $HERMES_HOME as the Hermes root like Hermes does
// (a delete or rename leaves a tombstone in profiles/.deleted; the export is a JSON stand-in for the archive and
// leaves out .env and auth.json). A profile named "no-export" fails its export.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const home = process.env.HERMES_HOME;
const [cmd, op, key, value] = process.argv.slice(2);
fs.appendFileSync(path.join(home, 'cli-calls.log'), `${JSON.stringify(process.argv.slice(2))}\n`);
if (cmd === 'plugins' && op === 'enable') {
  const file = path.join(home, 'config.yaml');
  const cfg = (fs.existsSync(file) && YAML.parse(fs.readFileSync(file, 'utf8'))) || {};
  if (fs.existsSync(path.join(home, 'refuse-plugins'))) { console.error('✗ plugins are managed'); process.exit(1); }
  cfg.plugins = { ...cfg.plugins, enabled: [...new Set([...(cfg.plugins?.enabled || []), key])] };
  fs.writeFileSync(file, YAML.stringify(cfg));
  process.exit(0);
}
if (cmd === 'profile') profile(process.argv.slice(3));
if (cmd !== 'config' || !['set', 'unset'].includes(op)) { console.error(`fake hermes: unsupported ${process.argv.slice(2).join(' ')}`); process.exit(2); }
if (value === 'refused-model') { console.error('✗ refused-model: not a model'); process.exit(1); }
const file = path.join(home, 'config.yaml');
const doc = YAML.parseDocument(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({});
const keys = key.split('.');
// Like Hermes: a scalar `model` shorthand becomes { default: <it> } before a sub-key is written.
if (keys[0] === 'model' && keys.length > 1 && typeof doc.get('model') === 'string') doc.set('model', doc.createNode({ default: doc.get('model') }));
if (op === 'set') {
  if (key === 'model.provider' && YAML.isMap(doc.get('model')) && doc.getIn(['model', 'provider']) !== value) { doc.deleteIn(['model', 'base_url']); doc.deleteIn(['model', 'api_mode']); }
  doc.setIn(keys, value);
} else if (doc.hasIn(keys)) doc.deleteIn(keys);
fs.writeFileSync(file, doc.toString());
console.log(`✓ ${op} ${key}`);

function fail(msg) { console.error(`✗ ${msg}`); process.exit(1); }
function profile(args) {
  const [sub, ...rest] = args;
  const pos = rest.filter((a) => !a.startsWith('-'));
  const flag = (name) => { const a = rest.find((x) => x.startsWith(`${name}=`)); if (a) return a.slice(name.length + 1); const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
  const dir = (n) => path.join(home, 'profiles', n);
  const tomb = (n) => path.join(home, 'profiles', '.deleted', n);
  const live = (n) => fs.existsSync(dir(n)) && !fs.existsSync(tomb(n));
  const setDesc = (n, text) => fs.writeFileSync(path.join(dir(n), 'profile.yaml'), YAML.stringify({ description: text, description_auto: false }));
  const read = (d) => Object.fromEntries(fs.readdirSync(d, { withFileTypes: true }).filter((e) => !['.env', 'auth.json'].includes(e.name)).map((e) => [e.name, e.isDirectory() ? read(path.join(d, e.name)) : fs.readFileSync(path.join(d, e.name), 'utf8')]));
  const writeTree = (d, tree) => { fs.mkdirSync(d, { recursive: true }); for (const [k, v] of Object.entries(tree)) typeof v === 'string' ? fs.writeFileSync(path.join(d, k), v) : writeTree(path.join(d, k), v); };
  if (sub === 'create') {
    const [n] = pos;
    if (live(n)) fail(`Profile '${n}' already exists`);
    fs.rmSync(tomb(n), { force: true });
    fs.mkdirSync(dir(n), { recursive: true });
    fs.writeFileSync(path.join(dir(n), 'SOUL.md'), 'You are a helpful assistant.\n');
    if (flag('--description')) setDesc(n, flag('--description'));
    console.log(`Profile '${n}' created`);
  } else if (sub === 'describe') {
    const [n] = pos;
    if (!live(n)) fail(`no profile ${n}`);
    const text = flag('--text');
    if (text) setDesc(n, text);
    console.log(text ? `Description updated for '${n}'.` : 'current');
  } else if (sub === 'rename') {
    const [a, b] = pos;
    if (!live(a)) fail(`no profile ${a}`);
    if (live(b)) fail(`Profile '${b}' already exists`);
    fs.rmSync(dir(b), { recursive: true, force: true });
    fs.renameSync(dir(a), dir(b));
    fs.rmSync(tomb(b), { force: true });
    fs.mkdirSync(path.dirname(tomb(a)), { recursive: true });
    fs.writeFileSync(tomb(a), 'renamed\n');
    console.log(`✓ Renamed ${a} → ${b}`);
  } else if (sub === 'export') {
    const [n] = pos;
    if (!live(n)) fail(`no profile ${n}`);
    if (n === 'no-export') fail('export failed');
    fs.writeFileSync(flag('-o'), JSON.stringify(read(dir(n))));
    console.log(`✓ Exported '${n}'`);
  } else if (sub === 'delete') {
    const [n] = pos;
    if (!rest.includes('-y')) fail('needs -y here');
    if (!live(n)) fail(`no profile ${n}`);
    fs.rmSync(dir(n), { recursive: true, force: true });
    fs.mkdirSync(path.dirname(tomb(n)), { recursive: true });
    fs.writeFileSync(tomb(n), 'deleted\n');
    console.log(`Profile '${n}' deleted.`);
  } else if (sub === 'import') {
    const [file] = pos;
    const n = flag('--name');
    if (live(n)) fail(`Profile '${n}' already exists`);
    fs.rmSync(tomb(n), { force: true });
    writeTree(dir(n), JSON.parse(fs.readFileSync(file, 'utf8')));
    console.log(`✓ Imported '${n}'`);
  } else fail(`unsupported profile ${sub}`);
  process.exit(0);
}
