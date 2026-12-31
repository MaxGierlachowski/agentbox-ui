// Slash commands in a chat: the menu behind "/" and running what was picked. Both are Hermes' own: the list is its
// `commands.catalog` (what this session can run), the skills' folders come from its skill list, and `slash.exec`
// runs a command or turns it into the message that starts the turn, as in Hermes' desktop app.

import { productText } from './i18n.mjs';

/** Skills in this folder (<skills>/shortcuts/<skill>) come first in the menu. */
const SHORTCUTS = 'shortcuts';
/** The catalog's group of Hermes' terminal app: its commands exist only there. */
const TERMINAL_ONLY = 'TUI';
// `/review` and the like answer when their work is under way, not at once.
const RUN_TIMEOUT_MS = 90000;
/** The request went out and no answer came (hermes-ws.mjs call()): Hermes may have done it all the same. */
export const noAnswer = (err) => /: timeout$|connection closed$/.test(err.message);

/** A skill's name as its command (Hermes agent/skill_commands.py slugify_skill_name). */
export const commandOf = (skill) => `/${skill.toLowerCase().replace(/[ _]/g, '-').replace(/[^\p{L}\p{N}-]/gu, '').replace(/-{2,}/g, '-').replace(/^-|-$/g, '')}`;
/** Hermes appends how a command is used, "(usage: /goal [text])": too long for a row. */
const short = (description) => productText(String(description ?? '').replace(/\s*\(usage: .*\)\s*$/s, '').replace(/\s+/g, ' ').trim());

/**
 * @param {any} catalog  Hermes' `commands.catalog`
 * @param {{ name: string, category?: string }[]} skills  Hermes' skill list, for the folders
 * @returns {{ name: string, description: string, kind: 'shortcut' | 'skill' | 'command' }[]} without the slash, shortcuts first
 */
export function slashMenu(catalog, skills = []) {
  const shortcuts = new Set(skills.filter((skill) => skill?.category === SHORTCUTS).map((skill) => commandOf(String(skill.name))));
  const terminal = new Set((catalog?.categories || []).filter((group) => group.name === TERMINAL_ONLY).flatMap((group) => group.pairs.map(([command]) => command)));
  const groups = { shortcut: [], skill: [], command: [] };
  for (const [command, description] of catalog?.pairs || []) {
    const isSkill = !!catalog.skills?.[command];
    // `slash_exec: false`: Hermes refuses it in a chat (/quit, /clear). Without the flag: a command of the user or of a plugin.
    if (!isSkill && (terminal.has(command) || catalog.commands?.[command]?.slash_exec === false)) continue;
    const kind = !isSkill ? 'command' : shortcuts.has(command) ? 'shortcut' : 'skill';
    groups[kind].push({ name: command.replace(/^\//, ''), description: short(description), kind });
  }
  return [...groups.shortcut, ...groups.skill, ...groups.command];
}

/** What can be run in the session `id`. `profile`: the Hermes profile it lives in. */
export async function loadSlashMenu(gateway, id, profile) {
  const [catalog, skills] = await Promise.all([
    gateway.call('commands.catalog', { session_id: id }),
    // Without the folders the menu only loses its order.
    gateway.rest('GET', `/api/skills?profile=${encodeURIComponent(profile)}`).catch((err) => { console.warn(`slash menu: no skill list: ${err.message}`); return []; }),
  ]);
  return slashMenu(catalog, Array.isArray(skills) ? skills : []);
}

/**
 * Runs `command` in the session `id`: `message` is what has to be sent for it (a skill, /plan), `output` what Hermes
 * answered or noted. Null when Hermes runs it only as a sent message (/compact, /model), or does not know it.
 * `unanswered`: no answer came, and it may have run all the same, so it is never sent again by itself.
 */
export async function runSlashCommand(gateway, id, command) {
  let result;
  try {
    result = await gateway.call('slash.exec', { session_id: id, command }, RUN_TIMEOUT_MS);
  } catch (err) {
    if (err.data?.reason === 'unsupported_command' || err.data?.reason === 'unknown_method') return null;
    if (noAnswer(err)) return { unanswered: true, output: '' };
    throw err;
  }
  const output = productText([result?.output, result?.warning, result?.notice].filter((part) => typeof part === 'string' && part.trim()).join('\n\n'));
  if (typeof result?.message === 'string' && result.message) return { message: result.message, output };
  return result?.type || output ? { output } : null;
}
