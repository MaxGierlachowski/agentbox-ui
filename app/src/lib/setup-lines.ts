// What Ace says in the setup chat: before each step, and in one line about a step that is behind.
import type { Onboarding, SetupArea, SetupId } from './box-api'
import type { Setup } from './box-setup'
import { t } from './i18n'
import { modelName } from './models'
import { roleOf, ROLES, type Role } from './setup-roles'

export type ChatStep = SetupId | 'autonomy'

const areaOf = (setup: Setup, id: ChatStep) => setup.areas.find((a) => a.id === id)
/** Whether a project is on the box ("team/app"; without a slash it is a sign in). */
const hasRepo = (setup: Setup) => !!areaOf(setup, 'repos')?.names.some((n) => n.includes('/'))

const APPS: Record<Role, () => string> = {
  developer: () => t('Wo redet und plant dein Team? Ich behalte beides für dich im Blick.'),
  finance: () => t('Wo sind deine Zahlen und Mails? Verbinde, was du nutzt. Ich lese nur, bis du etwas anderes sagst.'),
  'founder-ops': () => t('Womit führst du deine Firma? Verbinde, was du magst, der Rest kann warten.'),
  support: () => t('Wo schreiben dir deine Kunden?'),
  'designer-marketer': () => t('Wo sind deine Inhalte und Pläne?'),
  personal: () => t('Womit organisierst du deinen Alltag?'),
}

/** What Ace knows about the box: the name the owner gave it, and whether he needs an API key of his own instead of the Claude plan. */
export type BoxFacts = { name: string | null; needsKey: boolean }
/** `aiSoon`: signed in, Ace gives his first answer any moment. `chosen`: the introduction asked already what he may do
 * alone. `cloning`: projects are on their way. */
type Now = BoxFacts & { aiSoon?: boolean; chosen?: boolean; cloning?: boolean }

/** **bold** is shown bold. `greeted`: the step before already said hello. */
export function stepLine(id: ChatStep, setup: Setup, box: Now, greeted = false): string {
  const o = setup.onboarding
  const name = o?.name
  const role = roleOf(o)
  const nice = greeted ? t('Alles klar.') : name ? t('Freut mich, {name}.', { name }) : t('Freut mich.')
  switch (id) {
    case 'ai': return [
      t('Hallo, ich bin Ace.'), box.name ? t('Das hier ist **{box}**, deine eigene Agentbox.', { box: box.name }) : t('Das hier ist deine eigene Agentbox.'),
      t('Ich wohne darin und arbeite für dich, auch wenn deine Geräte aus sind.'),
    ].join(' ') + '\n\n' + (box.needsKey ? t('Zum Denken brauche ich einen API Schlüssel. Füge ihn unten ein, dann kann ich loslegen.') : t('Zum Denken brauche ich Claude. Melde dich mit deinem Claude Konto an, dann kann ich loslegen.'))
    case 'you': return `${box.aiSoon ? t('Danke, das hat geklappt.') : areaOf(setup, 'ai')?.done ? t('Danke, jetzt kann ich denken.') : t('Alles klar, das wartet auf deinem Board. Wir können trotzdem weitermachen.')} ${t('Erzähl mir kurz von dir, dann zeige ich dir nur, was zu dir passt.')}`
    case 'autonomy': return `${nice} ${box.chosen ? t('Was ich allein darf, hast du schon entschieden. Löschen, Bezahlen und alles, was nach außen geht, frage ich immer.') : t('Wie viel darf ich allein entscheiden? Löschen, Bezahlen und alles, was nach außen geht, frage ich immer.')}`
    case 'repos': return `${nice} ${t('Wo ist dein Code? Ich hole deine Projekte hierher und kümmere mich um die Schlüssel.')}`
    case 'accounts': return `${nice} ${role ? APPS[role]() : t('Welche Dienste nutzt du jeden Tag? Verbinde, was du magst, der Rest kann warten.')}`
    case 'toolkit': return hasRepo(setup) || box.cloning ? t('Jetzt die Skills für deine Projekte. Sie werden von selbst benutzt, wenn sie gebraucht werden.') : t('Diese Skills passen zu deiner Arbeit. Sie werden von selbst benutzt, wenn sie gebraucht werden.')
    case 'routines': return t('Manches kann ich erledigen, ohne dass du fragst. Das Ergebnis liegt in deiner Inbox, wenn du deinen Tag beginnst.')
    case 'devices': return t('Das ist der letzte Schritt. Nimm mich mit: Die App auf deinem Handy zeigt dasselbe Board, und ich kann dich fragen, wenn ich etwas brauche.')
    default: return ''
  }
}

const SHORT: Partial<Record<ChatStep, () => string>> = {
  ai: () => t('KI'), you: () => t('Über dich'), autonomy: () => t('Was Ace allein darf'), repos: () => t('Code'), accounts: () => t('Apps'),
  toolkit: () => t('Skills'), routines: () => t('Routinen'), devices: () => t('Handy'),
}
export const stepName = (id: ChatStep) => SHORT[id]?.() ?? ''

export const some = (names: string[]) => (names.length > 3 ? t('{names} und {n} weitere', { names: names.slice(0, 3).join(', '), n: names.length - 3 }) : names.join(', '))
const own = (o: Onboarding | null) => { const role = ROLES.find((r) => r.id === roleOf(o)); return role ? t(`${role.label}@@role`) : o?.about ?? '' }

/** What the box knows about a step that is behind: `ok` only when it confirmed it or the owner decided against it.
 * `short` is for places that show the step's name already. */
export function stepResult(id: SetupId, area: SetupArea | undefined, setup: Setup): { ok: boolean; text: string; short?: string } {
  const o = setup.onboarding
  if (area?.done) {
    switch (id) {
      case 'ai': return { ok: true, text: area.names.length ? t('Ace denkt mit {model}', { model: modelName(area.names[0]) }) : t('KI ist verbunden') }
      case 'you': return { ok: true, text: [o?.name, own(o)].filter(Boolean).join(', ') }
      case 'toolkit': return { ok: true, text: area.names.length > 3 ? t('{n} Fähigkeiten und Werkzeuge sind da', { n: area.names.length }) : some(area.names) || stepName(id) }
      case 'devices': return { ok: true, text: t('{names} verbunden', { names: some(area.names) || t('Handy') }) }
      default: return { ok: true, text: some(area.names) || stepName(id) }
    }
  }
  if (id === 'accounts' && areaOf(setup, 'browser')?.done && o?.completed.includes('accounts')) return { ok: true, text: t('Im Browser deiner Agentbox angemeldet') }
  if (id === 'routines' && o?.dismissed.includes(id)) return { ok: true, text: t('Im Moment keine Routinen') }
  if (id === 'repos' && o?.completed.includes('repos')) return { ok: false, text: t('Noch kein Code verbunden') }
  return { ok: false, text: t('Auf deinem Board: {step}', { step: stepName(id) }), short: t('Später, wartet als Karte') }
}
