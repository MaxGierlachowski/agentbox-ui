#!/usr/bin/env node
// A stand-in for Hermes' CLI in tests: `config set <key> <value>`, `config unset <key>` and `plugins enable <name>` on
// $HERMES_HOME/config.yaml, like `hermes config set` does (a provider switch drops the old provider's base_url and
// api_mode). Every call is appended to $HERMES_HOME/cli-calls.log. A model id "refused-model" fails like Hermes
// refusing a value.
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
