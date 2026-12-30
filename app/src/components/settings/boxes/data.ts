// What the pages of connected boxes read: the connections as the box knows them, and what the backend adds to them.
import { useEffect, useState } from 'react'
import type { ConnectedBox } from '@shared/boxes'
import { errorText, useBox } from '@/lib/box-api'
import { boxChats, boxProblem, problemOf, type BoxLink, type BoxRelation } from '@/lib/boxes'
import { t } from '@/lib/i18n'
import { useCan, useMe } from '@/lib/me'
import { toast } from '@/lib/store'

const isPending = (b: BoxLink) => b.state !== 'active' && b.state !== 'ended'

/** All connections. While one is being made the other side may act any moment, so it asks more often. */
export function useBoxLinks() {
  const [pending, setPending] = useState(false)
  const list = useBox<BoxLink[]>('boxes/list', undefined, pending ? 2500 : 15_000)
  const now = !!list.data?.some(isPending)
  useEffect(() => setPending(now), [now])
  return list
}

/** Who is in charge, also for people who may not connect boxes. Empty until it is loaded. */
export function useConnectedBoxes() {
  const [boxes, setBoxes] = useState<ConnectedBox[]>([])
  useEffect(() => { boxChats.list().then(setBoxes, () => {}) }, [])
  return boxes
}

/** Whether I may say what Ace answers this box himself: the person in charge, or whoever connects boxes. */
export function useMayRelease() {
  const me = useMe()
  const connect = useCan('boxes.connect')
  const answer = useCan('approvals.answer')
  return (box: ConnectedBox | undefined) => connect || (answer && !!me && box?.contact?.id === me.id)
}

export const relationText = (relation: BoxRelation) => (relation === 'own' ? t('Meine Box') : t('Mein Team'))
export const problemText = (e: unknown) => boxProblem(problemOf(e)) ?? errorText(e)

/** Runs a change; true when it worked, else a notice says why not. */
export async function tryChange(change: Promise<unknown>) {
  try { await change; return true } catch (e) { toast(problemText(e), 'error'); return false }
}
