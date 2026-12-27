// Before anything in Gmail, Calendar or Drive changes, the box asks the owner (agentbox: `writes/list`, `writes/answer`).
// The question comes up wherever the owner is and stays under "Needs you" until it is answered or 30 minutes old.
import { useSyncExternalStore } from 'react'
import { boxGet, boxPost, tryBox } from './box-api'
import { ApiError } from './connection'
import { keyLabel, toolLabel, type Target } from './finder'
import { t } from './i18n'

export type WriteRequest = { id: string; connector: string; name: string; target: Target; tool: string; args: unknown; askedAt: string }

let requests: WriteRequest[] = []
/** Put away with "Later": they no longer come up on their own. */
let later: string[] = []
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
const changed = () => listeners.forEach((l) => l())
const set = (next: WriteRequest[]) => {
  if (next.map((r) => r.id).join() === requests.map((r) => r.id).join()) return
  requests = next
  changed()
}

export const useWriteRequests = () => useSyncExternalStore(subscribe, () => requests)
/** The one to show now. */
export const useNextWrite = () => useSyncExternalStore(subscribe, () => requests.find((r) => !later.includes(r.id)))

/** False on a box from before this. */
export async function loadWrites() {
  try { set(await boxGet<WriteRequest[]>('writes/list')) } catch (e) { return !(e instanceof ApiError && e.status === 404) }
  return true
}
export const clearWrites = () => set([])
export const answerLater = (id: string) => { later = [...later, id]; changed() }
export async function answerWrite(id: string, allow: boolean) {
  await tryBox(boxPost('writes/answer', { id, allow }))
  await loadWrites()
}

/** The common ones in plain words; any other as the service calls it. */
const ACTIONS: Record<string, string> = {
  create_event: t('Termin anlegen'), update_event: t('Termin ändern'), delete_event: t('Termin löschen'), respond_to_event: t('Auf eine Einladung antworten'),
  create_draft: t('Entwurf schreiben'), create_label: t('Label anlegen'), create_file: t('Datei anlegen'), copy_file: t('Datei kopieren'),
}
const FIELDS: Record<string, string> = {
  summary: t('Titel'), title: t('Titel'), start: t('Beginn'), startTime: t('Beginn'), end: t('Ende'), endTime: t('Ende'), attendees: t('Gäste'), location: t('Ort'),
  description: t('Beschreibung'), to: t('An@@write'), subject: t('Betreff'), body: t('Text'),
}
export const actionLabel = (tool: string) => ACTIONS[tool] ?? toolLabel(tool)
export const fieldLabel = (name: string) => FIELDS[name] ?? keyLabel(name)

const text = (value: unknown): string => (typeof value === 'string' ? value : Array.isArray(value) && value.every((v) => typeof v !== 'object') ? value.join(', ') : JSON.stringify(value, null, 2))
/** The values of a call as rows. All of them: nobody may agree to something the app left out. */
export const valuesOf = (args: unknown): { name: string; value: string }[] =>
  typeof args === 'object' && args !== null && !Array.isArray(args) ? Object.entries(args).map(([name, value]) => ({ name, value: text(value) })) : args == null ? [] : [{ name: '', value: text(args) }]
