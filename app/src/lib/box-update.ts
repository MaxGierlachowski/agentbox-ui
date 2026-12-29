// Updating the box from the app: Settings → About (components/settings/BoxUpdateGroup.tsx) and, after an update of
// the app itself, the card at the edge (components/BackendVersionHint.tsx). agentbox answers through its Caddy
// (/hermes/api/box/update → system.update), not through this backend, so it also answers while the backend restarts.
import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { boxGet, boxPost } from './box-api'
import { ApiError } from './connection'
import { confirm } from './confirm'
import { t } from './i18n'
import { getState, toast } from './store'

export type UpdateStage = 'install' | 'configure' | 'restart'
export type BoxUpdate = {
  current: string; latest: string | null; available: boolean; running: boolean; failed: boolean; auto?: boolean
  /** Boxes before 0.1.0-rc.19 say neither how far an update is nor whether something works that it would cut off. */
  stage?: UpdateStage | null
  busy?: boolean
}
/** `box`: 'old' is a box that cannot update itself; null until it answered. */
type View = { account: string | null; box: BoxUpdate | 'old' | null; error: string }

const NONE: View = { account: null, box: null, error: '' }
let view = NONE
const listeners = new Set<() => void>()
const set = (patch: Partial<View>) => {
  view = { ...view, ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
/** What the open account's box said last. */
const current = () => (view.account === getState().account ? view : NONE)
export const useBoxUpdate = () => useSyncExternalStore(subscribe, current)

export async function loadBoxUpdate() {
  const { account } = getState()
  const before = current().box
  try {
    const box = await boxGet<BoxUpdate>('update')
    if (getState().account !== account) return
    set({ account, box })
    if (before && before !== 'old' && before.running && !box.running) {
      if (box.failed) toast(t('Das Update deiner Agentbox hat nicht geklappt'), 'error')
      else toast(t('Deine Agentbox ist aktuell'), 'success')
    }
  } catch (e) {
    // While the box restarts the request fails: what was known stays.
    if (e instanceof ApiError && e.status === 404 && getState().account === account) set({ account, box: 'old' })
  }
}

/** Asks first, unless the box says that nothing works on it. */
export async function startBoxUpdate() {
  const { account, box } = current()
  if (!box || box === 'old' || !box.latest || box.running) return
  if (box.busy !== false && !(await confirm(t('Agentbox jetzt aktualisieren?'), t('Alles startet dabei neu. Woran Ace und deine Agents gerade arbeiten, wird unterbrochen. Die App ist ein paar Minuten nicht erreichbar.'), t('Jetzt aktualisieren')))) return
  await forgetWish()
  set({ error: '', box: { ...box, running: true, failed: false, stage: null } })
  try {
    await boxPost('update/start', { version: box.latest })
  } catch (e) {
    if (getState().account === account) set({ box, error: e instanceof Error ? e.message : String(e) })
  }
}

export async function setAutoUpdate(on: boolean) {
  const show = (auto: boolean) => { const { box } = current(); if (box && box !== 'old') set({ box: { ...box, auto } }) }
  show(on)
  try {
    await boxPost('update/auto', { on })
  } catch (e) {
    show(!on)
    toast(e instanceof Error ? e.message : String(e), 'error')
  }
}

// ---------- the box follows the app ----------
// "Update" in the app means the boxes, too. The app restarts in between, so the wish is kept: the accounts whose box
// has not followed yet. An app that the store updated by itself leaves none, then the card asks.
const WISH = 'hk_box_update'
const wished = async (): Promise<string[]> => JSON.parse((await AsyncStorage.getItem(WISH).catch(() => null)) || '[]')

/** The demo has no account. */
const me = () => getState().account ?? ''

export const wishBoxUpdates = () => AsyncStorage.setItem(WISH, JSON.stringify(getState().accounts.map((a) => a.id))).catch(() => {})
export const boxUpdateWished = async () => (await wished()).includes(me())
export async function forgetWish() {
  const account = me()
  await AsyncStorage.setItem(WISH, JSON.stringify((await wished()).filter((id) => id !== account))).catch(() => {})
}
