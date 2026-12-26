// The kinds of work the setup knows, as agentbox's role ids, and what follows from them: which steps Ace asks for and
// what to start with. Pure functions (no platform imports), tested in app/test/setup-roles.test.ts.
import type { BoxStep, Onboarding, SetupArea, SetupId } from './box-api'

type Translate = (german: string, vars?: Record<string, string | number>) => string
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

export type FirstTask = { title: string; prompt: string }
/** Two tasks to start with. They need nothing that is not connected; with code on the box one is about it. */
export function firstTasks(role: Role | undefined, repo: string | undefined, t: Translate): FirstTask[] {
  const task = (title: string, prompt: string): FirstTask => ({ title: t(title, { repo: repo ?? '' }), prompt: t(prompt, { repo: repo ?? '' }) })
  switch (role) {
    case 'developer': return repo
      ? [task('Erklär mir, wie {repo} aufgebaut ist', 'Schau dir {repo} an und erkläre in einfachen Worten, wie es aufgebaut ist und was riskant aussieht.'), task('Finde einen Fehler in {repo}', 'Suche in {repo} nach einem kleinen Fehler, der sich lohnt. Zeig mir zuerst, was du gefunden hast.')]
      : [task('Bau eine kleine Web App', 'Bau eine kleine Web App nach meiner Idee und zeig mir, wie sie funktioniert. Frag mich zuerst nach der Idee.'), task('Erklär mir ein offenes Projekt', 'Hol dir ein öffentliches GitHub Projekt, das ich dir nenne, und erkläre auf einer Seite, wie es aufgebaut ist.')]
    case 'finance': return [task('Rechnungen auf einen Blick', 'Lies die Rechnungen, die ich dir gleich gebe, und mach eine Übersicht mit Summen, Steuer und Fälligkeit.'), task('Zwei Monate vergleichen', 'Vergleiche die Zahlen von zwei Monaten, die ich dir gleich gebe. Was hat sich geändert, und warum ist das wichtig?')]
    case 'founder-ops': return [task('Drei Wettbewerber vergleichen', 'Such mit mir drei Wettbewerber aus, vergleiche ihre Preise mit Quellen und sag mir, wo wir stehen.'), task('Meine Woche planen', 'Mach aus den Notizen, die ich dir gleich gebe, einen Plan für diese Woche mit den drei wichtigsten Dingen.')]
    case 'support': return [task('Eine Antwort freundlicher machen', 'Schreib die Antwort an einen Kunden, die ich dir gleich gebe, klar, freundlich und kurz.'), task('Einen Hilfeartikel schreiben', 'Schreib einen Hilfeartikel zu einer Frage, die Kunden oft stellen. Frag mich zuerst, welche.')]
    case 'designer-marketer': return [task('Beiträge für zwei Wochen planen', 'Plane unsere Beiträge für die nächsten zwei Wochen mit Thema, Text und Bildidee. Frag mich zuerst, worum es geht.'), task('Unsere Startseite prüfen', 'Schau dir unsere Startseite an wie jemand, der sie zum ersten Mal sieht, und sag mir, was besser geht. Frag mich nach der Adresse.')]
    case 'personal': return [task('Abendessen für die Woche', 'Plane einfache Abendessen für diese Woche und mach eine Einkaufsliste dazu.'), task('Ein Wochenende zu zweit planen', 'Plane ein Wochenende für zwei. Frag mich zuerst, wohin, wann und was es kosten darf.')]
    default: return [task('Drei Ideen, die mir Zeit sparen', 'Überlege, was mir bei meiner Arbeit am meisten Zeit sparen würde, und schlag mir drei Dinge vor.'), task('Aus Notizen einen Plan machen', 'Mach aus den Notizen, die ich dir gleich gebe, einen Plan für diese Woche.')]
  }
}
