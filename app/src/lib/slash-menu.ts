// The menu behind "/" in a chat's message field: when it is open, what it shows, what a pick writes.
// The entries come from the backend (GET /api/sessions/:id/commands), shortcuts first.
import type { SlashCommand } from '@shared/types'

/** What is typed after the "/", while the command's name is being written; null: no menu. */
export function slashQuery(text: string): string | null {
  return text.match(/^\/([^\s/]*)$/)?.[1].toLowerCase() ?? null
}

/** The entries for `query`, best first: the exact name, shortcuts, names that start with it, contain it, words in descriptions. */
export function filterCommands(commands: SlashCommand[], query: string): SlashCommand[] {
  if (!query) return commands
  const rank = ({ name, description, kind }: SlashCommand) => {
    const at = name.toLowerCase().indexOf(query)
    if (at < 0) return ` ${description.toLowerCase()}`.includes(` ${query}`) ? 4 : -1
    if (name.length === query.length) return 0
    if (kind === 'shortcut') return 1
    return at === 0 ? 2 : 3
  }
  return commands.map((command) => ({ command, rank: rank(command) })).filter((x) => x.rank >= 0).sort((a, b) => a.rank - b.rank).map((x) => x.command)
}

/** The field after a pick: ready for further words. */
export const pickedText = (command: SlashCommand) => `/${command.name} `
