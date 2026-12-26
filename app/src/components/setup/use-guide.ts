// Free text in the setup chat: Ace answers on the box (/api/box/guide). `answerOnly`: he starts no steps
// or installs of his own, the steps here come in a fixed order.
import { useEffect, useState } from 'react'
import { boxGet, boxPost, type Guide, type GuideItem } from '@/lib/box-api'

export type Reply = Extract<GuideItem, { text: string } | { command: string }>
const shown = (i: GuideItem): i is Reply => i.kind === 'assistant' || i.kind === 'error' || i.kind === 'question' || i.kind === 'approval'

export function useGuide() {
  const [guide, setGuide] = useState<Guide | null>(null)
  const working = !!guide && (guide.busy || guide.restarting)
  useEffect(() => {
    if (!working) return
    // A failed poll (Ace restarts with new skills) is only waited out.
    const timer = setInterval(() => { boxGet<Guide>('guide/get').then(setGuide, () => {}) }, 1000)
    return () => clearInterval(timer)
  }, [working])
  const change = async (route: string, input?: object) => { const next = await boxPost<Guide>(`guide/${route}`, input); setGuide(next); return next }
  return {
    working,
    /** Sends a message and returns its id, for `repliesTo`. */
    send: async (text: string) => (await change('send', { text, answerOnly: true })).items.findLast((i) => i.kind === 'user')?.id,
    approve: (id: string, choice: string) => change('approve', { id, choice }),
    retry: () => change('retry'),
    repliesTo(id: string): Reply[] {
      const items = guide?.items ?? []
      const from = items.findIndex((i) => i.id === id) + 1
      const to = items.findIndex((i, n) => n >= from && i.kind === 'user')
      return from ? items.slice(from, to < 0 ? undefined : to).filter(shown) : []
    },
    /** Ace still works on the answer to this message. */
    waits: (id: string) => working && guide!.items.findLast((i) => i.kind === 'user')?.id === id,
  }
}
