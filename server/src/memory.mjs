// Settings → Memory: what the assistant remembers. Hermes keeps it in two small files of the profile, entries
// divided by a line with "§": memories/USER.md (who the user is) and memories/MEMORY.md (the assistant's notes).
// A chat reads both when it starts, so a change counts from the next chat on.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseHermesYaml } from './library/fsutil.mjs';

const DELIMITER = '\n§\n';
/** The file of each list and Hermes' limit for it (config.yaml memory.<key>, else its default). */
const LISTS = {
  user: { file: 'USER.md', limitKey: 'user_char_limit', limit: 1375 },
  notes: { file: 'MEMORY.md', limitKey: 'memory_char_limit', limit: 2200 },
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const idOf = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);
const fileOf = (home, list) => path.join(home, 'memories', LISTS[list].file);

function read(home, list) {
  try {
    return fs.readFileSync(fileOf(home, list), 'utf8').split(DELIMITER).map((t) => t.trim()).filter(Boolean);
  } catch (err) {
    // Only a missing file is an empty list: a write after any other error would drop what is there.
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function limitOf(home, list) {
  const { limitKey, limit } = LISTS[list];
  try { return Number(parseHermesYaml(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8'))?.memory?.[limitKey]) || limit; } catch { return limit; }
}

/** Both lists: entries, characters used and the limit. */
export function readMemory(home) {
  return Object.fromEntries(Object.keys(LISTS).map((list) => {
    const entries = read(home, list);
    return [list, { entries: entries.map((text) => ({ id: idOf(text), text })), used: entries.join(DELIMITER).length, limit: limitOf(home, list) }];
  }));
}

/** Adds an entry (no id), changes one (id and text) or removes it (id and empty text). */
export function changeMemory(home, { list, id, text }) {
  if (!Object.hasOwn(LISTS, list)) throw fail('list: user or notes');
  const value = String(text ?? '').split(/\r?\n/).filter((line) => line.trim() !== '§').join('\n').trim();
  const entries = read(home, list);
  const at = id ? entries.findIndex((t) => idOf(t) === id) : entries.length;
  // Hermes wrote in the meantime: the caller shows an old state.
  if (at < 0) throw fail('This entry has changed. Load the list again.', 409);
  if (!id && !value) throw fail('text is missing');
  const next = [...entries.slice(0, at), ...(value ? [value] : []), ...entries.slice(at + 1)];
  // A list that is already too long may still get shorter.
  const size = next.join(DELIMITER).length;
  if (size > limitOf(home, list) && size >= entries.join(DELIMITER).length) throw fail('There is no more room. Shorten or remove an entry.', 413);
  const file = fileOf(home, list);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  // Personal notes: the file keeps its mode, a new one is for the owner only.
  const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600;
  fs.writeFileSync(tmp, next.length ? `${next.join(DELIMITER)}\n` : '', { mode });
  fs.renameSync(tmp, file);
}
