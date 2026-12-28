// Whether Ace answers, asked once his AI is connected. That takes up to half a minute, so in the talk with him the
// owner goes on meanwhile; only a failure shows up at the step.
import { useSyncExternalStore } from 'react'
import { boxGet, boxPost, errorText } from './box-api'
import { saveSetup } from './box-setup'
import { boxText } from './box-text'
import { lang } from './i18n'

/** `key`: he thinks with an API key instead of the owner's Claude account. */
type Check = { busy: boolean; problem: string | null; key: boolean }
let check: Check = { busy: false, problem: null, key: false }
let running: Promise<string | null> | null = null
const listeners = new Set<() => void>()
const set = (patch: Partial<Check>) => { check = { ...check, ...patch }; listeners.forEach((l) => l()) }
export const useAiCheck = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => check)

/** Asks Ace something small, then waits until he is up. Null once he is, else what went wrong. */
export function checkAi(key = check.key) {
  running ??= ask(key).then((problem) => { running = null; set({ busy: false, problem }); return problem })
  return running
}
/** The check that runs right now, if one does. */
export const aiCheck = () => running

async function ask(key: boolean) {
  set({ busy: true, problem: null, key })
  try {
    const probe = await boxPost<{ ok: boolean; message: string | null }>('ai/probe')
    if (!probe.ok) return boxText(probe.message ?? '', lang) || errorText(null)
    for (let i = 0; i < 40; i++) {
      if ((await boxGet<{ ready: boolean }>('ai').catch(() => null))?.ready) break
      await new Promise((r) => setTimeout(r, 1500))
    }
    await saveSetup({ completed: ['ai'] })
    return null
  } catch (e) { return errorText(e) }
}
