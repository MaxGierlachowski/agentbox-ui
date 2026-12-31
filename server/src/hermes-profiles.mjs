// Settings → Agents (ADR 0040): the Hermes profiles of this Hermes home, one row each, with their default model.
// Read straight from each profile's own files (config.yaml, profile.yaml, SOUL.md, state.db), nothing cached and
// nothing written here. Writes of the model go through Hermes' CLI (hermes-admin.mjs `setModel`).
//
//   kind   main   the profile this backend serves (HERMES_HOME)
//          ace    the system bot's own profile (<served>-ace, ADR 0035)
//          bot    any other profile that has been used (sessions in its state.db) or is a Hermes bot (profile.yaml
//                 ui_meta.hermes-bots)
//          unused a profile with no sessions and no bot entry
// A profile Hermes deleted (tombstone in profiles/.deleted) is not listed, even when its directory is still there.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseHermesYaml } from './library/fsutil.mjs';

/** A Hermes profile name as Hermes allows it (hermes_constants PROFILE_ID_RE; nothing that reads as a path or a flag). */
export const PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
// What makes a directory under profiles/ a profile for Hermes (hermes_constants _PROFILE_IDENTITY_MARKERS).
const MARKERS = ['config.yaml', '.env', 'SOUL.md', 'profile.yaml', 'auth.json', 'state.db'];

/** In the profile of the helper that answers other boxes (boxes/self-answer.mjs): it is nobody to talk to. */
export const BOXES_MARKER = 'agentbox-ui-boxes.json';
export const isBoxesHome = (home) => fs.existsSync(path.join(home, BOXES_MARKER));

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
  for (const raw of String(text || '').replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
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

/** profiles/<name> is a live Hermes profile: a valid id, no tombstone in profiles/.deleted, one of Hermes' identity files. */
export function isProfileDir(root, name) {
  if (!PROFILE_NAME.test(String(name || ''))) return false;
  if (fs.existsSync(path.join(root, 'profiles', '.deleted', name))) return false;
  return MARKERS.some((f) => fs.existsSync(path.join(root, 'profiles', name, f)));
}

/**
 * Every profile of the Hermes root as Hermes sees it: the root itself ("default") and each profiles/<name> with a
 * valid id and one of Hermes' identity files. A profile Hermes deleted or renamed keeps a tombstone in
 * profiles/.deleted/<name>; its directory can stay behind as a shell (e.g. <served>-mat after the rename to
 * Ace), but Hermes refuses to act on it, so it is no row here.
 */
export function profileHomes(root) {
  const out = [];
  if (fs.existsSync(path.join(root, 'config.yaml'))) out.push({ name: 'default', home: path.resolve(root) });
  let names = [];
  try { names = fs.readdirSync(path.join(root, 'profiles'), { withFileTypes: true }).filter((d) => d.isDirectory() && PROFILE_NAME.test(d.name)).map((d) => d.name).sort(); } catch { /* no profiles */ }
  for (const n of names) if (n !== 'default' && isProfileDir(root, n)) out.push({ name: n, home: path.join(root, 'profiles', n) });
  return out;
}

/**
 * The rows of Settings → Agents. `served`: the served profile's name; `ace`: the system bot's profile name.
 * Order: main, Ace, the bots (most recently used first), then the unused ones.
 */
export function listProfiles(root, { served, ace }) {
  const rows = profileHomes(root).filter((p) => !isBoxesHome(p.home)).map(({ name, home }) => {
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

/** SKILL.md files under `dir`, a few levels deep (skills/<category>/<skill>/SKILL.md), symlinks not followed. */
function countSkills(dir, depth = 0) {
  let n = 0;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    if (e.isFile() && e.name === 'SKILL.md') n++;
    else if (e.isDirectory() && depth < 4 && !e.name.startsWith('.')) n += countSkills(path.join(dir, e.name), depth + 1);
  }
  return n;
}

/**
 * What goes with a profile when it is deleted (the confirm dialog of Settings → Agents, ADR 0042): its sessions,
 * memory files, skills and cron jobs, counted from its own files.
 */
export function profileContents(home) {
  let memory = 0;
  try { memory = fs.readdirSync(path.join(home, 'memories'), { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).length; } catch { /* none */ }
  let crons = 0;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(home, 'cron', 'jobs.json'), 'utf8'));
    crons = (Array.isArray(d) ? d : Array.isArray(d?.jobs) ? d.jobs : Object.values(d?.jobs || {})).length;
  } catch { /* none */ }
  return { sessions: sessionStats(home).sessions, memory, skills: countSkills(path.join(home, 'skills')), crons };
}
