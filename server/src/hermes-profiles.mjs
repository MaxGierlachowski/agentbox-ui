// Settings → Agents (ADR 0040): the Hermes profiles of this Hermes home, one row each, with their default model.
// Read straight from each profile's own files (config.yaml, profile.yaml, SOUL.md, state.db), nothing cached and
// nothing written here. Writes of the model go through Hermes' CLI (hermes-admin.mjs `setModel`).
//
//   kind   main   the profile this backend serves (HERMES_HOME)
//          ace    the system bot's own profile (<served>-ace, ADR 0035)
//          bot    any other profile that has been used (sessions in its state.db) or is a Hermes bot (profile.yaml
//                 ui_meta.hermes-bots)
//          unused a profile with no sessions and no bot entry, e.g. the leftover <served>-mat after the rename to Ace

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseHermesYaml } from './library/fsutil.mjs';

/** A Hermes profile name as Hermes allows it (and nothing that could be read as a path or a CLI flag). */
export const PROFILE_NAME = /^[A-Za-z0-9][\w.-]{0,63}$/;

const readYaml = (file) => { try { return parseHermesYaml(fs.readFileSync(file, 'utf8')) || {}; } catch { return null; } };
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** `model` of a config.yaml → { model, provider } (null when it names none). Same reading as readBotModel. */
export function modelOf(config) {
  const m = config?.model;
  if (typeof m === 'string') return str(m) ? { model: m.trim(), provider: null } : null;
  const model = str(m?.default) || str(m?.model);
  return model ? { model, provider: str(m?.provider) } : null;
}

/** The first line of SOUL.md that says something (no heading, no blank), cut to one short line. */
export function soulLine(text) {
  for (const raw of String(text || '').split('\n')) {
    const line = raw.replace(/^[#>*\-\s]+/, '').trim();
    if (line && !raw.trim().startsWith('#')) return line.length > 160 ? `${line.slice(0, 157)}…` : line;
  }
  return null;
}

/** Sessions in a profile's state.db: how many, and the last activity (unix seconds); zeros when there is none. */
export function sessionStats(home) {
  const file = path.join(home, 'state.db');
  if (!fs.existsSync(file)) return { sessions: 0, lastActive: null };
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const r = db.prepare('SELECT COUNT(*) AS n, MAX(COALESCE(last_activity_at, started_at)) AS at FROM sessions').get();
    return { sessions: Number(r?.n) || 0, lastActive: Number(r?.at) || null };
  } catch { return { sessions: 0, lastActive: null }; } finally { try { db?.close(); } catch { /* closed */ } }
}

/** Every profile of the Hermes root: the root itself ("default") and each profiles/<name> with a config.yaml. */
export function profileHomes(root) {
  const out = [];
  if (fs.existsSync(path.join(root, 'config.yaml'))) out.push({ name: 'default', home: path.resolve(root) });
  let names = [];
  try { names = fs.readdirSync(path.join(root, 'profiles'), { withFileTypes: true }).filter((d) => d.isDirectory() && PROFILE_NAME.test(d.name)).map((d) => d.name).sort(); } catch { /* no profiles */ }
  for (const n of names) if (n !== 'default' && fs.existsSync(path.join(root, 'profiles', n, 'config.yaml'))) out.push({ name: n, home: path.join(root, 'profiles', n) });
  return out;
}

/**
 * The rows of Settings → Agents. `served`: the served profile's name; `ace`: the system bot's profile name.
 * Order: main, Ace, the bots (most recently used first), then the unused ones.
 */
export function listProfiles(root, { served, ace }) {
  const rows = profileHomes(root).map(({ name, home }) => {
    const meta = readYaml(path.join(home, 'profile.yaml')) || {};
    const botTitle = str(meta?.ui_meta?.['hermes-bots']?.title);
    let soul = null;
    try { soul = soulLine(fs.readFileSync(path.join(home, 'SOUL.md'), 'utf8')); } catch { /* none */ }
    const stats = sessionStats(home);
    const kind = name === served ? 'main' : name === ace ? 'ace' : botTitle || stats.sessions > 0 ? 'bot' : 'unused';
    return {
      name,
      kind,
      title: botTitle || str(meta?.display_name),
      description: str(meta?.description)?.replace(/\s+/g, ' ') || soul,
      model: modelOf(readYaml(path.join(home, 'config.yaml'))),
      sessions: stats.sessions,
      lastActive: stats.lastActive,
    };
  });
  const rank = { main: 0, ace: 1, bot: 2, unused: 3 };
  return rows.sort((a, b) => rank[a.kind] - rank[b.kind] || (b.lastActive || 0) - (a.lastActive || 0) || a.name.localeCompare(b.name));
}

/** The home of profile `name` under `root` (null when there is no such profile). */
export function profileHome(root, name) {
  if (!PROFILE_NAME.test(String(name || ''))) return null;
  return profileHomes(root).find((p) => p.name === name)?.home || null;
}
