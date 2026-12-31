// Demo data of the menu behind "/" (GET /api/sessions/:id/commands), and what the demo's commands answer.
import type { CommandAnswer, SlashCommand } from '@shared/types'
import { lang } from './i18n'

const L = (en: string, de: string) => (lang === 'de' ? de : en)

export const demoCommands = (): SlashCommand[] => [
  { name: 'daily-brief', kind: 'shortcut', description: L('Sum up what changed since yesterday.', 'Fasst zusammen, was sich seit gestern geändert hat.') },
  { name: 'wrap-up', kind: 'shortcut', description: L('Check what is still open in this chat and close it.', 'Prüft, was in diesem Chat noch offen ist, und schließt ihn ab.') },
  { name: 'code-review', kind: 'skill', description: L('Review a change for bugs and missing tests.', 'Prüft eine Änderung auf Fehler und fehlende Tests.') },
  { name: 'invoice-check', kind: 'skill', description: L('Compare invoices with their orders and list what does not match.', 'Vergleicht Rechnungen mit ihren Bestellungen und listet Abweichungen auf.') },
  { name: 'release-notes', kind: 'skill', description: L('Write release notes from the merged changes.', 'Schreibt Release Notes aus den gemergten Änderungen.') },
  { name: 'goal', kind: 'command', description: 'Set a standing goal Agentbox works on across turns until achieved' },
  { name: 'plan', kind: 'command', description: 'Write a markdown implementation plan without executing anything' },
  { name: 'status', kind: 'command', description: 'Show session, model, token, and context info' },
  { name: 'title', kind: 'command', description: 'Set a title for the current session' },
  { name: 'usage', kind: 'command', description: 'Show token usage and rate limits' },
]

/** /status only answers; everything else starts a turn in the demo. */
export const demoCommandAnswer = (text: string): CommandAnswer | null => (/^\/status\s*$/.test(text)
  ? { name: '/status', output: '**Model:** Claude Opus 5.5\n\n**Context:** 48,000 / 200,000 (24%)\n\n**Agent running:** No' }
  : null)
