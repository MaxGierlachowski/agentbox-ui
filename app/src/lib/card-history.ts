// The history of a card (GET /api/sessions/:id/history): who did what with it. Shown in the card's people panel, and its
// answers to approvals and questions in the chat, where they were given.
import { useCallback, useEffect, useState } from 'react'
import { COLUMNS, type CardHistory } from '@shared/types'
import { api } from './connection'
import { hm, t } from './i18n'
import { useSeveralPeople } from './me'
import { usePeople, type Person } from './people'

const NONE: CardHistory[] = []

/** Oldest first; empty alone on the box and on a backend without it. Asked for again whenever `version` changes. */
export function useCardHistory(id: string, version: unknown): CardHistory[] {
  const several = useSeveralPeople()
  const [entries, setEntries] = useState(NONE)
  const load = useCallback(() => {
    let current = true
    if (several) api<{ entries: CardHistory[] }>(`/api/sessions/${encodeURIComponent(id)}/history`).then((r) => { if (current) setEntries(r.entries) }, () => {})
    return () => { current = false }
  }, [id, several])
  useEffect(load, [load, version])
  return several ? entries : NONE
}

/** Somebody's name as it is today; as it was then when nobody knows the id any more. */
const nameNow = (people: Record<string, Person>, by: CardHistory['by']) => (by.id && people[by.id]?.name) || by.name

/** "Erlaubt von Diana, 14:32", for the chat and the inbox. */
export function answerText(action: CardHistory['action'], name: string, at: number) {
  const values = { name, time: hm(at) }
  return action === 'approved' ? t('Erlaubt von {name}, {time}', values) : action === 'denied' ? t('Abgelehnt von {name}, {time}', values) : t('Beantwortet von {name}, {time}', values)
}
export const useAnswerText = (entry: CardHistory) => answerText(entry.action, nameNow(usePeople(), entry.by), entry.at)

/** One line of the history, in words. */
export function useHistoryText({ by, action, target }: CardHistory): string {
  const people = usePeople()
  const name = nameNow(people, by)
  switch (action) {
    case 'created': return t('{name} hat die Karte angelegt', { name })
    case 'assigned':
      if (!target) return t('{name} hat die Zuständigkeit entfernt', { name })
      if (target === by.id) return t('{name} hat die Karte übernommen', { name })
      return t('{name} hat {other} zuständig gemacht', { name, other: people[target]?.name ?? '?' })
    case 'column':
      if (target === 'auto') return t('{name} hat die Spalte auf automatisch gestellt', { name })
      return t('{name} hat die Karte nach {column} verschoben', { name, column: COLUMNS.find((c) => c.id === target)?.label ?? '' })
    case 'archived': return t('{name} hat die Karte archiviert', { name })
    case 'restored': return t('{name} hat die Karte wiederhergestellt', { name })
    case 'snoozed': return t('{name} hat die Karte gesnoozt', { name })
    case 'woken': return t('{name} hat die Karte aufgeweckt', { name })
    case 'label': return target ? t('{name} hat das Label {label} gesetzt', { name, label: target }) : t('{name} hat das Label entfernt', { name })
    case 'stopped': return t('{name} hat Ace gestoppt', { name })
    case 'approved': return t('{name} hat eine Freigabe erteilt', { name })
    case 'denied': return t('{name} hat eine Freigabe abgelehnt', { name })
    case 'answered': return t('{name} hat eine Rückfrage beantwortet', { name })
    default: return name
  }
}
