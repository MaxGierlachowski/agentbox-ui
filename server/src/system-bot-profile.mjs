// The system bot's own Hermes profile (`<profile>-mat`, ADR 0032 / 0034): how Agentbox UI sets it up for
// learning and what Settings → Mat shows and edits of it. Only ever the bot's home, never the served profile.
//
// Hermes learns by itself through its background review (agent/background_review.py): after a turn, a fork of
// the agent looks at the conversation and saves to memory (memories/MEMORY.md) and creates or patches skills
// (skills/<name>/SKILL.md). Automatic reviews fire every `memory.nudge_interval` user turns and every
// `skills.creation_nudge_interval` tool iterations (default 10 each), so the bot's short sessions would never
// reach them; Agentbox UI therefore lowers the intervals in the bot's profile and also asks for a review
// explicitly (`/refine` through the gateway's slash.exec) after a conversation turn and a feedback run.
// A write approval gate (`memory.write_approval`, `skills.write_approval`) would stage the bot's writes for a
// human in a session nobody watches: off in its profile. Skills the review creates are marked
// `created_by: "agent"` in skills/.usage.json; that is how Settings tell the bot's own skills from the ones
// its profile was cloned with.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import YAML from 'yaml';
import { scanSkillDirs, frontmatter } from './library/skills.mjs';

/** What the bot's profile config must say (dotted path -> value); written only when different. */
export const BOT_CONFIG = {
  'memory.memory_enabled': true,
  'memory.nudge_interval': 2,
  'memory.write_approval': false,
  'skills.creation_nudge_interval': 6,
  'skills.write_approval': false,
  'auxiliary.background_review.enabled': true,
};

/** The memory entry delimiter of Hermes' MemoryStore (tools/memory_tool_store.py ENTRY_DELIMITER). */
export const MEMORY_DELIMITER = '\n§\n';
const memoryFile = (home) => path.join(home, 'memories', 'MEMORY.md');
const configFile = (home) => path.join(home, 'config.yaml');
const usageFile = (home) => path.join(home, 'skills', '.usage.json');
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function readDoc(home) {
  const file = configFile(home);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const doc = YAML.parseDocument(text, { keepSourceTokens: true });
  if (doc.errors.length) throw new Error(`${file} does not parse: ${doc.errors[0].message}`);
  if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({});
  return { file, doc };
}

/**
 * Sets the learning switches in the bot's config.yaml (BOT_CONFIG); everything else in the file and its comments
 * stay. Idempotent: returns the paths it changed ([] when all was right). Throws when the file does not parse.
 */
export function ensureBotConfig(home) {
  if (!fs.existsSync(home)) return [];
  const { file, doc } = readDoc(home);
  const changed = [];
  for (const [dotted, value] of Object.entries(BOT_CONFIG)) {
    const keys = dotted.split('.');
    const cur = doc.getIn(keys);
    if (cur === value) continue;
    // A scalar where a section belongs (e.g. `memory: null`) becomes a section.
    for (let i = 1; i < keys.length; i++) {
      const sect = doc.getIn(keys.slice(0, i), true);
      if (sect != null && !YAML.isMap(sect)) doc.setIn(keys.slice(0, i), doc.createNode({}));
    }
    doc.setIn(keys, value);
    changed.push(dotted);
  }
  if (changed.length) writeAtomic(file, doc.toString({ lineWidth: 0 }));
  return changed;
}

function disabledSkills(home) {
  try {
    const list = YAML.parse(fs.readFileSync(configFile(home), 'utf8'))?.skills?.disabled;
    return new Set(Array.isArray(list) ? list.map(String) : []);
  } catch { return new Set(); }
}

function usage(home) {
  try { const u = JSON.parse(fs.readFileSync(usageFile(home), 'utf8')); return u && typeof u === 'object' ? u : {}; } catch { return {}; }
}

/**
 * The bot's skills for Settings: the ones it created itself (`created_by` "agent", or "learn" when taught in a
 * conversation) or patched since, with whether they are switched on. `inherited` counts the other skills of its
 * profile (cloned with it).
 * @returns {{ skills: { name: string, description: string, origin: 'created'|'patched', enabled: boolean, patches: number, at: string|null }[], inherited: number }}
 */
export function listBotSkills(home) {
  const dir = path.join(home, 'skills');
  const off = disabledSkills(home);
  const u = usage(home);
  const skills = [];
  let inherited = 0;
  for (const e of fs.existsSync(dir) ? scanSkillDirs(dir) : []) {
    const rec = u[e.name] && typeof u[e.name] === 'object' ? u[e.name] : {};
    const own = rec.created_by === 'agent' || rec.created_by === 'learn';
    const patches = Number(rec.patch_count) || 0;
    if (!own && !patches) { inherited++; continue; }
    if (rec.state === 'archived') continue;
    let description = '';
    try { description = String(frontmatter(fs.readFileSync(path.join(e.dir, 'SKILL.md'), 'utf8')).data?.description || ''); } catch { /* unreadable */ }
    skills.push({ name: e.name, description: description.slice(0, 300), origin: own ? 'created' : 'patched', enabled: !off.has(e.name), patches, at: rec.last_patched_at || rec.created_at || null });
  }
  skills.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  return { skills, inherited };
}

function skillEntry(home, name) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(name || ''))) return null;
  return scanSkillDirs(path.join(home, 'skills')).find((e) => e.name === name) || null;
}

/** One skill of the bot: its SKILL.md (null when it has none of that name). */
export function readBotSkill(home, name) {
  const e = skillEntry(home, name);
  if (!e) return null;
  return { name, text: fs.readFileSync(path.join(e.dir, 'SKILL.md'), 'utf8').slice(0, 40000) };
}

/** Switches a skill of the bot on or off (`skills.disabled` of its config.yaml). */
export function setBotSkillEnabled(home, name, enabled) {
  if (!skillEntry(home, name)) return false;
  const { file, doc } = readDoc(home);
  const list = new Set((doc.getIn(['skills', 'disabled'])?.toJSON?.() ?? doc.getIn(['skills', 'disabled']) ?? []).map(String));
  if (enabled) list.delete(name); else list.add(name);
  if (!YAML.isMap(doc.get('skills', true))) doc.set('skills', doc.createNode({}));
  doc.setIn(['skills', 'disabled'], doc.createNode([...list].sort()));
  writeAtomic(file, doc.toString({ lineWidth: 0 }));
  return true;
}

/**
 * Removes a skill of the bot the way Hermes' curator does: moved to skills/.archive/<name>-<time> (recoverable),
 * its usage record marked archived.
 */
export function archiveBotSkill(home, name, now = Date.now()) {
  const e = skillEntry(home, name);
  if (!e) return false;
  const to = path.join(home, 'skills', '.archive', `${name}-${now}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(e.dir, to);
  const u = usage(home);
  if (u[name] && typeof u[name] === 'object') {
    u[name] = { ...u[name], state: 'archived', archived_at: new Date(now).toISOString() };
    writeAtomic(usageFile(home), `${JSON.stringify(u, null, 2)}\n`);
  }
  return true;
}

/** The bot's memory, entry by entry ({ index, id, text }); id is a hash so a stale removal misses safely. */
export function memoryEntries(home) {
  let text = '';
  try { text = fs.readFileSync(memoryFile(home), 'utf8'); } catch { return []; }
  return text.split(MEMORY_DELIMITER).map((t) => t.trim()).filter(Boolean).map((t, index) => ({ index, id: sha(t), text: t.slice(0, 2000) }));
}

/** Removes one memory entry (by its id from memoryEntries); false when it is not there (any more). */
export function removeMemoryEntry(home, id) {
  let text = '';
  try { text = fs.readFileSync(memoryFile(home), 'utf8'); } catch { return false; }
  const parts = text.split(MEMORY_DELIMITER).map((t) => t.trim()).filter(Boolean);
  const keep = parts.filter((t) => sha(t) !== id);
  if (keep.length === parts.length) return false;
  writeAtomic(memoryFile(home), keep.join(MEMORY_DELIMITER) + (keep.length ? '\n' : ''));
  return true;
}
