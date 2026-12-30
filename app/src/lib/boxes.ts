// Connected boxes (ADR 0055). Connecting is the box's (/api/box/boxes/*, agentbox: docs/plan/v1-interfaces.md,
// "Connected boxes"), the questions are the backend's (/api/boxes*, shared/boxes.ts). Both exist only where the backend
// names them: `useStore((s) => s.boxes)`.
import type { AnswerBox, AskBox, BoxQuestion, BoxQuestions, ConnectedBox, ReleasedFact } from '@shared/boxes'
import type { BoxState } from '@shared/peer'
import { boxGet, boxPost } from './box-api'
import { api, ApiError } from './connection'
import { t } from './i18n'

export type BoxRelation = 'own' | 'team'
type PersonRef = { id: string; name: string }
/** Another box, or a link that is out for one. `details`: only for people who may connect boxes. */
export type BoxLink = {
  id: string
  /** Empty while nobody took the link. */
  name: string
  state: BoxState
  online: boolean | null
  outdated: boolean
  details: {
    ownName: string; label: string | null; relation: BoxRelation; person: string | null
    contact: PersonRef | null; invitedBy: PersonRef | null
    /** Six digits, while somebody has to compare them. */
    code: string | null
    seenAt: string | null; createdAt: string; expiresAt: string | null; endedAt: string | null
  } | null
}
export type BoxOffer = { name: string; person: string; expiresAt: string }

export const boxLinks = {
  list: () => boxGet<BoxLink[]>('boxes/list'),
  /** The only answer that holds the link. */
  invite: () => boxPost<{ box: BoxLink; link: string }>('boxes/invite'),
  withdraw: (id: string) => boxPost('boxes/inviteRevoke', { id }),
  restore: (id: string) => boxPost<BoxLink>('boxes/inviteRestore', { id }),
  look: (link: string) => boxPost<BoxOffer>('boxes/look', { link }),
  accept: (link: string, relation: BoxRelation) => boxPost<BoxLink>('boxes/accept', { link, relation }),
  confirm: (id: string) => boxPost<BoxLink>('boxes/confirm', { id }),
  reject: (id: string) => boxPost('boxes/reject', { id }),
  /** `label: null`: back to its own name. `contact`: id of the person open questions go to. */
  update: (id: string, changes: { label?: string | null; contact?: string; relation?: BoxRelation }) => boxPost<BoxLink>('boxes/update', { id, ...changes }),
  end: (id: string) => boxPost<BoxLink>('boxes/end', { id }),
}

const at = (id: string) => `/api/boxes/${encodeURIComponent(id)}`
const question = (id: string) => `/api/boxes/questions/${encodeURIComponent(id)}`
const send = <T>(path: string, json: object, method = 'POST') => api<T>(path, { method, json })
export const boxChats = {
  list: () => api<{ boxes: ConnectedBox[] }>('/api/boxes').then((r) => r.boxes),
  questions: (box: string, before?: number) => api<BoxQuestions>(`${at(box)}/questions${before ? `?before=${before}` : ''}`),
  ofCard: (card: string) => api<{ questions: BoxQuestion[] }>(`/api/boxes/questions?card=${encodeURIComponent(card)}`).then((r) => r.questions),
  question: (id: string) => api<{ question: BoxQuestion }>(question(id)).then((r) => r.question),
  ask: (box: string, ask: AskBox) => send<{ question: BoxQuestion }>(`${at(box)}/questions`, ask).then((r) => r.question),
  write: (id: string, text: string) => send<{ question: BoxQuestion }>(`${question(id)}/messages`, { text }).then((r) => r.question),
  answer: (id: string, answer: AnswerBox) => send<{ question: BoxQuestion }>(`${question(id)}/answer`, answer).then((r) => r.question),
  cancel: (id: string) => send<{ question: BoxQuestion }>(`${question(id)}/cancel`, {}).then((r) => r.question),
  released: (box: string) => api<{ facts: ReleasedFact[] }>(`${at(box)}/released`).then((r) => r.facts),
  release: (box: string, text: string) => send<{ fact: ReleasedFact }>(`${at(box)}/released`, { text }).then((r) => r.fact),
  changeReleased: (box: string, id: string, text: string) => send<{ fact: ReleasedFact }>(`${at(box)}/released/${encodeURIComponent(id)}`, { text }, 'PATCH').then((r) => r.fact),
  takeBack: (box: string, id: string) => api(`${at(box)}/released/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

export type BoxTone = 'info' | 'warning' | 'success' | 'neutral'
/** Where a question is, in two or three words. `person`: who is in charge over there, `contact`: here. */
export function questionState(q: Pick<BoxQuestion, 'state' | 'direction' | 'waitsFor' | 'disconnected' | 'forMe'>, box: { name: string; person: string | null; contact?: { name: string } | null }): { text: string; tone: BoxTone } {
  if (q.state === 'answered') return { text: t('Beantwortet@@box'), tone: 'success' }
  if (q.state === 'declined') return { text: t('Abgelehnt@@box'), tone: 'neutral' }
  if (q.state === 'expired') return { text: t('Abgelaufen@@box'), tone: 'neutral' }
  if (q.state === 'cancelled') return { text: q.disconnected ? t('Beendet@@box') : t('Zurückgezogen@@box'), tone: 'neutral' }
  if (q.state === 'working') return { text: t('Ace prüft'), tone: 'info' }
  if (q.forMe) return { text: t('Wartet auf dich@@box'), tone: 'warning' }
  if (q.waitsFor === 'here') return { text: q.direction === 'in' && box.contact ? t('Wartet auf {name}', { name: box.contact.name }) : t('Wartet auf eine Antwort@@box'), tone: 'warning' }
  return { text: t('Wartet auf {name}', { name: box.person ?? box.name }), tone: 'warning' }
}

/** Texts around what is released. `self`: Ace answers alone from it (`useStore((s) => s.boxesSelf)`), else he only suggests. */
export function releaseTexts(self: boolean) {
  return self
    ? {
        title: t('Was Ace selbst beantworten darf'), hint: t('Alles andere kommt zuerst zu dir. Entscheidungen immer.'), option: t('Ace darf das künftig selbst beantworten'),
        released: t('Freigegeben. Ace darf das jetzt selbst beantworten.'), takenBack: t('Zurückgenommen. Ace fragt dich wieder.'), sent: t('Gesendet. Nächstes Mal antwortet Ace selbst.'),
      }
    : {
        title: t('Was Ace für Vorschläge nutzt'), hint: t('Jede Antwort kommt zuerst zu dir.'), option: t('Ace darf das künftig für Vorschläge nutzen'),
        released: t('Freigegeben. Ace nutzt das für seine Vorschläge.'), takenBack: t('Zurückgenommen.'), sent: t('Gesendet. Ace nutzt das für seine nächsten Vorschläge.'),
      }
}

/** Why connecting or asking did not work (`code` of the error), as a sentence with what to do next. */
export function boxProblem(code: string, box = ''): string | null {
  switch (code) {
    case 'unknown': return t('Diesen Link gibt es nicht. Prüf, ob du ihn ganz kopiert hast.')
    case 'expired': return t('Dieser Link ist abgelaufen. Bitte die Person, die ihn geschickt hat, um einen neuen.')
    case 'used': return t('Dieser Link wurde schon benutzt. Bitte die Person, die ihn geschickt hat, um einen neuen.')
    case 'revoked': return t('Dieser Link wurde zurückgezogen. Bitte die Person, die ihn geschickt hat, um einen neuen.')
    case 'own': return t('Das ist der Link deiner eigenen Box. Schick ihn an die Person mit der anderen Box.')
    case 'connected': return t('Mit dieser Box bist du schon verbunden.')
    case 'offline': return t('Die andere Box ist gerade nicht erreichbar. Versuch es später noch einmal, der Link gilt weiter.')
    case 'outdated': return t('Die andere Box braucht ein Update. Danach funktioniert der Link.')
    case 'update': return t('Deine Box braucht ein Update. Danach funktioniert der Link.')
    case 'full': return t('Mehr als 50 Verbindungen gehen nicht. Trenne eine oder zieh eine offene Einladung zurück.')
    case 'limit': return t('Heute gehen keine neuen Fragen an {box} mehr. Morgen geht es weiter, offene Fragen laufen normal.', { box })
    case 'ended': return t('Diese Verbindung ist beendet. Der Chat bleibt hier zum Lesen.')
    case 'over': return t('Diese Frage ist schon beendet.')
    case 'too_long': return t('Dieser Text ist zu lang.')
    case 'ace_turns': return t('Ace hat hier oft genug geschrieben. Jetzt muss ein Mensch antworten.')
  }
  return null
}
/** The code of a failed call, for `boxProblem`. */
export const problemOf = (err: unknown) => (err instanceof ApiError ? err.code ?? '' : '')
