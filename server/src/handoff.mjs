// Wires the agentbox-labels delegation backend (server/hermes-plugin/agentbox-labels, ADR 0038) into the served
// Hermes profile, once a label names a bot: the plugin's files under <home>/plugins, the plugin enabled through
// Hermes' own CLI (its admission checks run there), then config.yaml: delegation.backend and the profiles the
// labels name (delegation.backends.agentbox-labels.profiles).
//
// Hermes fails closed on a configured backend that is not loaded, so delegation.backend is set only after the
// plugin is enabled. A backend the user chose (anything but unset or `default`) is left alone and reported. A
// change applies to chats started afterwards (Hermes builds delegate_task once per session).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { isBoxesHome } from './hermes-profiles.mjs';
import { parseHermesDoc } from './library/fsutil.mjs';

export const PLUGIN = 'agentbox-labels';
export const PLUGIN_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hermes-plugin', PLUGIN);
const FILES = ['plugin.yaml', '__init__.py'];

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

/** Copies a bundled Hermes plugin (default: agentbox-labels) into <home>/plugins/<name> where it is missing or outdated. Returns whether it changed. */
export function placePlugin(home, src = PLUGIN_SRC, name = PLUGIN) {
  const dest = path.join(home, 'plugins', name);
  const stale = FILES.filter((f) => read(path.join(src, f)) !== read(path.join(dest, f)));
  if (!stale.length) return false;
  fs.mkdirSync(dest, { recursive: true });
  for (const f of stale) fs.copyFileSync(path.join(src, f), path.join(dest, f));
  return true;
}

const enabledIn = (cfg, name = PLUGIN) => [].concat(cfg?.plugins?.enabled || []).includes(name);

/** `hermes plugins enable <name>`. Hermes refuses while config.yaml changes under it ("retry"): a few tries. */
async function enablePlugin(run, name, retryMs) {
  for (let i = 0; ; i++) {
    try { await run(['plugins', 'enable', name]); return; } catch (err) {
      if (i >= 3 || !/retry/i.test(err.message)) throw err;
      await new Promise((r) => setTimeout(r, retryMs * (i + 1)));
    }
  }
}

export const CONSULT_PLUGIN_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hermes-plugin', 'agentbox-consult');

/**
 * The read-only plugin of Ace's helpers (ADR 0043) in the profile `home`: its files, switched on, loaded into the
 * running gateway (`reload`; an enable does that itself). `busy`: a helper runs in that profile, and loading the
 * plugin again would leave its hook out for a moment, so an outdated copy is not replaced now. Throws when it is not
 * in place. Returns whether something changed.
 */
export async function ensureConsultPlugin({ home, run, reload, busy = false, src = CONSULT_PLUGIN_SRC, retryMs = 1500 }) {
  const name = path.basename(src);
  const on = () => {
    const doc = parseHermesDoc(read(path.join(home, 'config.yaml')) ?? '', { keepSourceTokens: true });
    if (doc.errors.length) throw new Error(`config.yaml does not parse: ${doc.errors[0].message}`);
    const p = doc.toJSON()?.plugins;
    return enabledIn({ plugins: p }, name) && ![].concat(p?.disabled || []).includes(name);
  };
  const stale = FILES.some((f) => read(path.join(src, f)) !== read(path.join(home, 'plugins', name, f)));
  if (stale && busy) throw new Error('the plugin is updated once the open question to this profile is answered');
  const placed = placePlugin(home, src, name);
  if (on()) { if (placed) await reload(home); return placed; }
  await enablePlugin(run, name, retryMs);
  if (!on()) throw new Error(`${name} is not enabled in config.yaml`);
  return true;
}

/**
 * @param {{ home: string, profiles: { name: string, labels: string[] }[], run: (args: string[]) => Promise<string>, src?: string, retryMs?: number }} o
 *   run: the hermes CLI for the served profile
 * @returns {Promise<{ status: 'off'|'ok'|'other-backend'|'error', backend?: string, error?: string, changed: boolean }>}
 */
export async function ensureHandoff({ home, profiles, run, src = PLUGIN_SRC, retryMs = 1500 }) {
  const file = path.join(home, 'config.yaml');
  const text = read(file) ?? '';
  const doc = parseHermesDoc(text, { keepSourceTokens: true });
  if (doc.errors.length) return { status: 'error', error: `config.yaml does not parse: ${doc.errors[0].message}`, changed: false };
  const cfg = doc.toJSON() || {};
  const wired = cfg.delegation?.backend === PLUGIN;
  // No bot label and never wired: nothing to do (no plugin, no config change).
  if (!profiles.length && !wired) return { status: 'off', changed: false };

  let changed = placePlugin(home, src);
  if (!enabledIn(cfg)) {
    try { await enablePlugin(run, PLUGIN, retryMs); } catch (err) { return { status: 'error', error: err.message.split('\n').pop().slice(0, 300), changed }; }
    changed = true;
  }
  // Read again: `hermes plugins enable` rewrote config.yaml.
  const after = parseHermesDoc(read(file) ?? '', { keepSourceTokens: true });
  if (after.errors.length) return { status: 'error', error: `config.yaml does not parse: ${after.errors[0].message}`, changed };
  if (!enabledIn(after.toJSON())) return { status: 'error', error: `${PLUGIN} is not enabled in config.yaml`, changed };

  const backend = after.getIn(['delegation', 'backend']);
  if (backend && backend !== 'default' && backend !== PLUGIN) return { status: 'other-backend', backend, changed };
  let edit = false;
  if (backend !== PLUGIN) { after.setIn(['delegation', 'backend'], PLUGIN); edit = true; }
  const want = profiles.map((p) => ({ name: p.name, labels: p.labels }));
  const have = after.getIn(['delegation', 'backends', PLUGIN, 'profiles']);
  if (JSON.stringify(YAML.isNode(have) ? have.toJSON() : have ?? null) !== JSON.stringify(want)) {
    after.setIn(['delegation', 'backends', PLUGIN, 'profiles'], after.createNode(want));
    edit = true;
  }
  if (edit) {
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, after.toString({ lineWidth: 0 }));
    fs.renameSync(tmp, file);
  }
  return { status: 'ok', changed: changed || edit };
}

/** The Hermes profiles a label can name: <root>/profiles/<name> with a config.yaml, minus `hidden` (the system bot's). */
export function botProfiles(root, hidden = []) {
  let names = [];
  try { names = fs.readdirSync(path.join(root, 'profiles'), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch { return []; }
  return names.filter((n) => !hidden.includes(n) && !isBoxesHome(path.join(root, 'profiles', n)) && fs.existsSync(path.join(root, 'profiles', n, 'config.yaml'))).sort();
}
