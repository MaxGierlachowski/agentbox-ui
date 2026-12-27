// The kinds of work the setup knows, as agentbox's role ids, and what follows from them: which steps Ace asks
// for. Pure functions (no platform imports), tested in app/test/setup-roles.test.ts.
import type { BoxStep, Onboarding, SetupArea, SetupId } from './box-api'

export type Role = 'developer' | 'finance' | 'founder-ops' | 'support' | 'designer-marketer' | 'personal'

/** `words`: how people describe it themselves, German and English. */
export const ROLES: { id: Role; label: string; words: RegExp }[] = [
  { id: 'developer', label: 'Software', words: /entwickl|develop|software|engineer|cod(e|ing)|program|web ?dev|devops|\bcto\b/i },
  { id: 'finance', label: 'Finanzen', words: /finan|\bcfo\b|account(ant|ing)|buchhalt|controll|rechnung|invoice|steuer|\btax/i },
  { id: 'support', label: 'Kundenservice', words: /support|kunden|customer|helpdesk|ticket/i },
  { id: 'designer-marketer', label: 'Marketing', words: /market|content|social|\bseo\b|design|brand|marke|werbung|campaign|kampagne/i },
  { id: 'founder-ops', label: 'Gründung und Leitung', words: /gründ|found|\bceo\b|startup|geschäftsführ|inhaber|owner|business|compan|unternehm|manag/i },
  { id: 'personal', label: 'Privates', words: /privat|personal|zuhause|zu hause|\bhome\b|famil|haushalt|household|studi|student|reise|travel/i },
]
export const roleIn = (text: string) => ROLES.find((r) => r.words.test(text))?.id
/** Kinds of work the box knows too: from templates and older setups, to pick in the settings. */
export const MORE_ROLES = [{ id: 'manager', label: 'Teamleitung' }, { id: 'data', label: 'Daten und Analysen' }, { id: 'devops', label: 'Server und Betrieb' }]

/** The box keeps several; what Ace is used for most is the first one the setup knows, `custom` for own words. */
export const mainRole = (roles: string[] = []) => roles.find((id): id is Role | 'custom' => id === 'custom' || ROLES.some((r) => r.id === id))
export const roleOf = (o: Onboarding | null) => { const main = mainRole(o?.roles); return main === 'custom' ? undefined : main }
/** Another answer to "most" takes the place of the one before it; all others stay. */
export const withMainRole = (roles: string[], role: Role | 'custom') => [role, ...roles.filter((id) => id !== role && (roles.includes(role) || id !== mainRole(roles)))]

/** Someone who writes software is asked for their code, everybody else for their apps. */
export const chatSteps = (o: Onboarding | null): SetupId[] => ['ai', 'you', roleOf(o) === 'developer' ? 'repos' : 'accounts', 'toolkit', 'routines', 'devices']

const SAVED: Partial<Record<SetupId, BoxStep>> = { ai: 'ai', you: 'role', repos: 'repos', accounts: 'accounts', toolkit: 'toolkit' }
/** The box calls these done at the first sign in or with the skills it came with; the chat goes on when the owner does. */
const OWNER_GOES_ON: SetupId[] = ['repos', 'accounts', 'toolkit']

/** Whether the chat is past this step: finished, left for later or not wanted. */
export function passed(id: SetupId, areas: SetupArea[], o: Onboarding | null) {
  const area = areas.find((a) => a.id === id)
  const step = SAVED[id]
  if (step && id !== 'ai' && o?.completed.includes(step)) return true
  if (area?.later || o?.later.includes(id) || o?.dismissed.includes(id)) return true
  return !!area?.done && !OWNER_GOES_ON.includes(id)
}
/** Where the chat goes on, on every device: the first step that is not passed; the length of `steps` at the end. */
export function chatPosition(steps: SetupId[], areas: SetupArea[], o: Onboarding | null) {
  const at = steps.findIndex((id) => !passed(id, areas, o))
  return at < 0 ? steps.length : at
}
