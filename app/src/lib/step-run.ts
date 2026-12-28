// Work of a setup step that takes the box a while (starting routines, installing skills): it goes on behind the
// owner's back, also when the talk with Ace is left, and the step's line tells how far it is. A failure stays there
// with a way to try again.
import { useSyncExternalStore } from 'react'
import { errorText, type SetupId } from './box-api'
import { toast } from './store'

export type StepRun = { busy: boolean; done: number; total: number; problem: string | null; retry: () => void }
type Tell = (done: number, total: number) => void

let runs: Partial<Record<SetupId, StepRun>> = {}
const listeners = new Set<() => void>()
const set = (id: SetupId, patch: Partial<StepRun>) => { runs = { ...runs, [id]: { ...runs[id]!, ...patch } }; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const stepRun = (id: SetupId) => runs[id]
export const useStepRun = (id: SetupId) => useSyncExternalStore(subscribe, () => runs[id])

/** `work` has to go on where it stopped when it is called again. */
export async function runStep(id: SetupId, work: (tell: Tell) => Promise<void>): Promise<void> {
  if (runs[id]?.busy) return
  set(id, { busy: true, done: 0, total: 0, problem: null, retry: () => runStep(id, work) })
  try {
    await work((done, total) => set(id, { done, total }))
    set(id, { busy: false })
  } catch (e) {
    const problem = errorText(e)
    // Nobody looks at the step any more.
    if (!listeners.size) toast(problem, 'error')
    set(id, { busy: false, problem })
  }
}
