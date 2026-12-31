// App state: one small external store fed by the REST API + the /api/events SSE stream, both over
// iroh. Mirrors web/src/lib/store.ts (same endpoints, same events), without DOM APIs.
import { useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { DEFAULT_PROJECT, type AgentInfo, type MemoryChange, type MemoryView, type AgentItem, type AgentModelChange, type AgentProfilesView, type ProfileBackup, type ProfileContents, type ProfileSoul, type ProfileUndo, type ProfileWrite, type AgentSourceInfo, type Automation, type AutomationOp, type BotSourceOverrides, type BotSourceTrust, type BotSourcesView, type Column, type CommandAnswer, type HermesSettings, type InboxItem, type KanbanActive, type Label, type LabelColor, type KanbanStats, type ModelOptions, type OpenItem, type OutgoingMessage, type Places, type QuickChat, type QuickProfile, type Routine, type Session, type SettingsView, type SlashCommand, type SpendMonth, type SubscriptionsView, type SystemBotStatus, type Tab as TabId, type ThreadMessage, type UsageView } from '@shared/types'
import type { InboxBoxes } from '@shared/boxes'
import { applyBoxes, getBoxes, putInbox, resetBoxes, subscribeBoxes } from './box-questions'
import type { PluginInfo, PluginList } from '@shared/plugins'
import { parsePairingLink } from '@shared/pairing'
import type { Connection } from './signin'
import { activeTarget, api, ApiError, clearMedia, connect, currentTarget, deviceName, disconnect, forgetGateway, getBackend, isNetworkError, loadAccounts, pageConfig, pruneMedia, rememberGateway, saveAccounts, setDemoBackend, Superseded, Unauthorized, type Target } from './connection'
import { accountId, cleanName, upsertAccount, type Account } from './accounts'
import { clearCache, initCache, readCache, setCacheSpace, trimMessages, writeCache } from './cache'
import { appInBackground, notifyInboxItem, syncRemotePush } from './notify'
import { wantsNotification } from './push-settings'
import { atTime, lang, t } from './i18n'
import { canAnswer, canChangeCard } from './me'
import { track as trackEvent } from './analytics'
import { agentTimelinePath } from './agents'
import { isAgentSource, upgradeInboxItem } from '@shared/inbox-groups'
import { deadline, makeTrack, patient } from './sync'
import { forgetPeople, isForMe, loadMe, loadPeople, showPeople } from './people'
import { emitDevicesEvent } from './devices'
import { disableWebPush } from './pwa'
import { emitLibraryEvent } from './library-events'
import { emitArtifactsEvent } from './artifacts-events'
import { mergeWindow, oldestId, prependPage } from './thread-window'
import { carMode, useCarMode } from './car-mode'
import { DEFAULT_HEARTBEAT_MS, isQuiet, newerBuild, ResyncGate, type Hello } from '@shared/live-stream'
import { handledBuild, markBuildHandled, reloadPage, runningBuild, servesThisUi } from './ui-build'
import { claimNewChatDraft, unsentState } from './unsent'
import { perfStart } from './perf'
import { reuse } from './reuse'

export type Auth = 'unknown' | 'unpaired' | 'connecting' | 'ok' | 'refused' | 'offline'
/** board, inbox or a plugin tab (`plugin:<id>`, shared/plugins.ts). */
export type Tab = TabId

type State = {
  auth: Auth
  /** The Agentboxes this device is signed in to (ADR 0049), and the open one (null: none, or the demo). */
  accounts: Account[]
  account: string | null
  error: string | null
  sessions: Record<string, Session>
  gateway: boolean
  voice: Voice
  speechAvailable: boolean
  preferHostDictation: boolean
  transcription: boolean | null
  live: boolean
  /** Optional time window in days, 0 = none: the newest chats, older ones page in while scrolling. */
  days: number
  system: boolean
  /** Board filter (ADR 0026): show snoozed cards (with their wake-up time). Per device, off by default. */
  showSnoozed: boolean
  /** Chat-tab filter (ADR 0026): show archived feed entries (dimmed). Per device, off by default. */
  showArchived: boolean
  /** Chat-tab filter (ADR 0027): show snoozed feed entries (with their wake-up time). Per device, off by default. */
  showQuickSnoozed: boolean
  /** Board filter (ADR 0028): show archived cards (dimmed, with "Restore"). Per device, off by default. */
  showBoardArchived: boolean
  /** The board's archive (ADR 0028), kept apart from `sessions` so its cards are never on the board. */
  boardArchive: BoardArchive
  /** Where the next older page starts; null = everything is loaded. */
  nextCursor: string | null
  loadingMore: boolean
  tab: Tab
  column: Column
  openId: string | null
  openedFromDraft: string | null
  messages: ThreadMessage[]
  loadingThread: boolean
  /** The open thread has messages older than the oldest one loaded (lib/thread-window.ts). */
  hasMoreOlder: boolean
  loadingOlder: boolean
  /** A search hit to scroll to and mark in the open thread. */
  highlight: { id: string; msgId: number } | null
  /** What the last slash command answered (components/thread/CommandAnswer.tsx). */
  commandAnswer: (CommandAnswer & { sessionId: string }) | null
  streaming: { id: string; text: string } | null
  pendingFirst: { id: string; text: string; ts: number } | null
  /** agentSources: the agent sources plugins registered (ADR 0033); none = no agent filter, no agent push switch. */
  inbox: { open: OpenItem[]; items: InboxItem[]; unread: number; loaded: boolean; agentSources: AgentSourceInfo[] }
  /** An inbox entry to scroll to and expand (a notification for an automation without a chat). */
  inboxFocus: string | null
  /** In-app notices, newest last (components/Toast.tsx shows up to three as a stack). */
  toasts: ToastItem[]
  // Stale-while-revalidate: background loads in flight (header progress bar), when the board data
  // shown was loaded (the offline hint says "as of …"), and whether it came from the cache.
  syncing: number
  boardAt: number | null
  hydrated: boolean
  /** Demo mode: sample data from demo.ts instead of a backend. */
  demo: boolean
  /** Plugins of the backend (GET /api/plugins); their tabs join board and inbox when switched on. */
  plugins: PluginInfo[]
  /** Bumped by the SSE event `plugin`: mounted plugin views refetch. */
  pluginRev: Record<string, number>
  /**
   * The Chat tab (ADR 0022), kept apart from `sessions` so its chats never reach the board: the feed
   * (GET /api/quick, SSE `quick`), and cards of Chat-tab sessions opened from elsewhere (search, inbox)
   * that the loaded feed does not hold.
   */
  quick: QuickState
  /** Plain web served by the backend: the backend serves another UI build (components/NewVersionHint). */
  newBuild: string | null
  /** What the backend's hello says about itself (version, install); null until the first hello. */
  backend: Pick<Hello, 'version' | 'install'> | null
  /** Served by an Agentbox; known from the last visit or the page itself before the backend says hello. */
  onBox: boolean
  /** The backend can be connected with other boxes (ADR 0055); otherwise the app shows nothing of it. */
  boxes: boolean
  /** Questions of connected boxes that wait for me, for the badge (the questions: lib/box-questions.ts). */
  boxesForMe: number
  /** Ace answers them alone from what is released; otherwise he only suggests (`releaseTexts` in lib/boxes.ts). */
  boxesSelf: boolean
  /** The "backend is older" hint was closed for this run of the app. */
  backendHintClosed: boolean
  /** Projects, labels and bot profiles (ADR 0038; GET /api/projects, SSE `places`); null until loaded or on an older backend. */
  places: Places | null
  /** Cards of other projects the app opened anyway (search, inbox, a notification): never on the board. */
  elsewhere: Record<string, Session>
  /** The board's project (per device): only its cards are loaded and shown. */
  project: string
  /** The board's label filter (per device): cards with any of these labels (OR); empty = every card. */
  labelFilter: string[]
  /** The board's person filter (per device): 'me', somebody's id, or null for every card. */
  personFilter: string | null
  /** Hermes Kanban task counts (Heute view, GET /api/kanban/stats): null until loaded, or CLI off/failed. */
  kanban: KanbanStats
  /** Active cron jobs for the Heute "routines" row (GET /api/kanban/routines): null until loaded. */
  routines: Routine[] | null
  /** Hermes Kanban's own running/blocked tasks by title (GET /api/kanban/active): null until loaded or CLI off. */
  kanbanActive: KanbanActive
  /** The Inbox tab's own view toggle (Verlauf / Heute): local to the tab, not persisted. */
  inboxView: 'verlauf' | 'heute'
}
type QuickState = { items: Record<string, QuickChat>; cards: Record<string, Session>; nextCursor: string | null; loaded: boolean; loadingMore: boolean; profile: QuickProfile | null }
const NO_QUICK: QuickState = { items: {}, cards: {}, nextCursor: null, loaded: false, loadingMore: false, profile: null }
/** `items`: the archived cards loaded (GET /api/board/archive, while the filter is on); `count`: all of them, from the backend. */
type BoardArchive = { items: Record<string, Session>; count: number; loaded: boolean }
const NO_ARCHIVE: BoardArchive = { items: {}, count: 0, loaded: false }

/** What belongs to the open account: another one starts without it (leave). */
const BLANK = {
  sessions: {},
  gateway: false,
  transcription: null,
  speechAvailable: false,
  live: false,
  boardArchive: NO_ARCHIVE,
  nextCursor: null,
  loadingMore: false,
  tab: 'board',
  openId: null,
  openedFromDraft: null,
  messages: [],
  loadingThread: false,
  hasMoreOlder: false,
  loadingOlder: false,
  highlight: null,
  commandAnswer: null,
  streaming: null,
  pendingFirst: null,
  inbox: { open: [], items: [], unread: 0, loaded: false, agentSources: [] },
  inboxFocus: null,
  boardAt: null,
  hydrated: false,
  demo: false,
  plugins: [],
  pluginRev: {},
  quick: NO_QUICK,
  newBuild: null,
  backend: null,
  onBox: false,
  boxes: false,
  boxesForMe: 0,
  boxesSelf: false,
  backendHintClosed: false,
  places: null,
  elsewhere: {},
  project: DEFAULT_PROJECT,
  labelFilter: [],
  personFilter: null,
  kanban: null,
  routines: null,
  kanbanActive: null,
} satisfies Partial<State>

let state: State = {
  ...BLANK,
  auth: 'unknown',
  voice: 'auto',
  preferHostDictation: false,
  accounts: [],
  account: null,
  error: null,
  days: 0,
  system: false,
  showSnoozed: false,
  showArchived: false,
  showQuickSnoozed: false,
  showBoardArchived: false,
  column: 'doing',
  toasts: [],
  syncing: 0,
  inboxView: 'verlauf',
}
const listeners = new Set<() => void>()
const set = (patch: Partial<State> | ((s: State) => Partial<State>)) => {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
  listeners.forEach((l) => l())
}
export const getState = () => state
/** Plain subscription outside React (keep-alive policy). */
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
/**
 * A slice of the state; re-renders when `select` returns a different value (Object.is). `select` must return
 * the same object for the same state: a primitive, a slice of it, or something memoized on its input
 * (docs/performance.md). The subscription is one stable function: an inline one would make React
 * unsubscribe and subscribe again on every render of every component that reads the store.
 */
export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state))
}

export type Voice = 'auto' | 'off' | 'host'
export const VOICE_KEY = 'hk_read_aloud'
export function restoreVoice(value: string | null) {
  set({ voice: value === 'host' || value === 'off' ? value : 'auto' })
}
const voiceReady = AsyncStorage.getItem(VOICE_KEY).then(async (value) => {
  // Keep the explicit host opt-in from the first browser version.
  if (!value && await AsyncStorage.getItem('hk_car_tts') === '1') return restoreVoice('host')
  restoreVoice(value)
}).catch(() => {})

export async function setVoice(voice: Voice) {
  set({ voice })
  try { await AsyncStorage.setItem(VOICE_KEY, voice) }
  catch { toast(t('Diese Einstellung gilt nur bis zum Neuladen.'), 'error') }
}

export const HOST_DICTATION_KEY = 'hk_host_dictation'
export function restoreHostDictation(value: string | null) {
  const preferred = value === '1'
  if (state.preferHostDictation === preferred) return
  set({ preferHostDictation: preferred })
  if (preferred && state.auth === 'ok') checkTranscription()
}
const dictationReady = AsyncStorage.getItem(HOST_DICTATION_KEY).then(restoreHostDictation).catch(() => {})

// One retry for transient failures. A later check or an account switch supersedes a pending one.
const voiceChecks = { speechAvailable: 0, transcription: 0 }
function checkVoice(field: keyof typeof voiceChecks, path: string) {
  const backend = getBackend()
  if (!backend || !state.gateway) return
  const check = ++voiceChecks[field]
  const current = () => check === voiceChecks[field] && backend === getBackend() && state.gateway
  const probe = async (retry: boolean) => {
    if (!current()) return
    try {
      const result = await api<{ available: boolean }>(path)
      if (current()) set({ [field]: result?.available === true })
    } catch (error) {
      if (!current()) return
      if (retry && (isNetworkError(error) || (error instanceof ApiError && error.status >= 500))) {
        setTimeout(() => probe(false), 1000)
      } else set({ [field]: false })
    }
  }
  probe(true)
}

export const checkSpeech = () => checkVoice('speechAvailable', '/api/speech')
// A transcription check can enumerate audio devices. Ask on opening General and once on
// connection for clients that chose host dictation, never for each composer.
export const checkTranscription = () => checkVoice('transcription', '/api/transcribe')

export async function setHostDictation(preferHostDictation: boolean) {
  set({ preferHostDictation })
  try { await AsyncStorage.setItem(HOST_DICTATION_KEY, preferHostDictation ? '1' : '0') }
  catch { toast(t('Diese Einstellung gilt nur bis zum Neuladen.'), 'error') }
}

/** A tap opens `sessionId`'s chat, else `itemId`'s inbox entry (an automation without a chat). `action`: a button (e.g. Undo). */
export type ToastItem = { id: number; kind: 'info' | 'error' | 'success'; text: string; description?: string; sessionId?: string | null; itemId?: string; action?: ToastAction }
export type ToastAction = { label: string; run: () => void }
let toastId = 0
/** A notice: `text` is the title, `description` an optional second line; a click opens `sessionId`. */
export function toast(text: string, kind: 'info' | 'error' | 'success' = 'info', sessionId?: string | null, description?: string, itemId?: string) {
  set((s) => ({ toasts: [...s.toasts, { id: ++toastId, kind, text, description, sessionId, itemId }].slice(-5) }))
}
/** A notice with a button (the library's "Undo"); it stays a little longer than a plain one. */
export function toastAction(text: string, kind: 'info' | 'error' | 'success', action: ToastAction, description?: string) {
  set((s) => ({ toasts: [...s.toasts, { id: ++toastId, kind, text, description, action }].slice(-5) }))
}
export const dismissToast = (id?: number) => set((s) => ({ toasts: id == null ? [] : s.toasts.filter((x) => x.id !== id) }))

const disconnected = (state: State) => state.auth !== 'ok' || !state.live
export const carOffline = () => carMode() && disconnected(state)
export function useCarOffline() {
  const car = useCarMode()
  return useStore((state) => car && disconnected(state))
}

const handle = (err: unknown, quiet = false) => {
  if (err instanceof Superseded) return
  // Served by the backend: not signed in (any more) → the sign-in on the pairing screen.
  if (err instanceof Unauthorized) { set({ auth: currentTarget()?.kind === 'origin' ? 'unpaired' : 'refused' }); return }
  // A background refresh that cannot reach the backend keeps what is on screen; the header says offline.
  if (quiet && isNetworkError(err)) return
  toast(err instanceof Error ? err.message : String(err), 'error')
}

/** Counts a load the user waits for, for the header's progress bar; `quiet` (background refreshes) does not. */
const track = makeTrack((d) => set((s) => ({ syncing: Math.max(0, s.syncing + d) })))

// ---------- cache ----------
type BoardCache = { sessions: Session[]; gateway: boolean }
type QuickCache = { items: QuickChat[]; profile: QuickProfile | null }
type InboxCache = Omit<State['inbox'], 'loaded'>

/** Startup: the last board and inbox from the cache, before the connection is even up. */
function hydrate() {
  const board = readCache<BoardCache>('board')
  const inbox = readCache<InboxCache>('inbox')
  const plugins = readCache<PluginInfo[]>('plugins')
  const quick = readCache<QuickCache>('quick')
  if (quick) set({ quick: { ...NO_QUICK, items: Object.fromEntries(quick.data.items.map((x) => [x.id, x])), profile: quick.data.profile, loaded: true } })
  if (inbox) set({ inbox: { ...inbox.data, items: inbox.data.items.map(upgradeInboxItem), agentSources: inbox.data.agentSources ?? [], loaded: true } })
  if (plugins) set({ plugins: plugins.data })
  if (!board) return
  set({ sessions: Object.fromEntries(board.data.sessions.filter(inProject).map((s) => [s.id, s])), gateway: false, boardAt: board.at, hydrated: true })
  pickColumn(board.data.sessions)
}
const persistBoard = () => writeCache<BoardCache>('board', { sessions: Object.values(state.sessions), gateway: state.gateway }, 1000)
const persistQuick = () => writeCache<QuickCache>('quick', { items: Object.values(state.quick.items).filter((x) => !x.id.startsWith('local:')), profile: state.quick.profile }, 1000)
const persistInbox = () => { const { loaded: _, ...rest } = state.inbox; writeCache<InboxCache>('inbox', rest, 1000) }
const threadKey = (id: string) => `thread:${id}`
const persistThread = (id: string, messages: ThreadMessage[]) => writeCache(threadKey(id), trimMessages(messages.filter((m) => !m.live)))

// ---------- accounts (ADR 0049) ----------
/** Leaves the open account: nothing of it stays on screen, and nothing it still sends arrives. */
function leave() {
  boots++
  clearTimeout(retryTimer)
  clearTimeout(reloadTimer)
  stopEvents()
  if (state.demo) { setDemoBackend(null); clearCache() }
  else if (state.account) savePlace()
  disconnect()
  emitLibraryEvent({ rev: -1, reason: 'reset' })
  generation++
  paged = false
  loadedThread = null
  archiving.clear()
  quickIds.clear()
  forgetPeople()
  resetBoxes()
  set({ ...BLANK, account: null })
}

/** The account behind `target` is the open one from now on; one this device does not know yet joins the list. */
async function enter(target: Target, name?: string) {
  await initCache()
  const known = await loadAccounts()
  const accounts = upsertAccount(known, target, name)
  if (JSON.stringify(accounts) !== JSON.stringify(known)) await saveAccounts(accounts)
  set({ accounts })
  show(accountId(target))
}

/** The account's project and label filter, and its board as it was last seen. */
function show(id: string) {
  claimNewChatDraft(id)
  setCacheSpace(id)
  showPeople()
  const place = readCache<Pick<State, 'project' | 'labelFilter' | 'personFilter'>>('place')
  // Only a box serves its page behind its own login (`proxy`).
  const servedByBox = pageConfig?.auth === 'proxy' && state.accounts.find((a) => a.id === id)?.target.kind === 'origin'
  set({ account: id, boxes: false, boxesSelf: false, ...place?.data, onBox: readCache<boolean>('onBox')?.data ?? servedByBox })
  if (!state.hydrated) hydrate()
}

export async function switchAccount(id: string) {
  const next = state.accounts.find((a) => a.id === id)
  if (!next || id === state.account) return
  leave()
  set({ auth: 'connecting', error: null })
  show(id)
  await rememberGateway(next.target)
  savePrefs()
  await bootstrap()
}

export async function renameAccount(id: string, name: string) {
  const accounts = state.accounts.map((a) => (a.id === id ? { ...a, name: cleanName(name) || a.name } : a))
  set({ accounts })
  await saveAccounts(accounts)
}

/** Forgets an account on this device. The open one: the next account opens, without one the pairing screen. */
export async function removeAccount(id: string) {
  const gone = state.accounts.find((a) => a.id === id)
  if (!gone) return
  const accounts = state.accounts.filter((a) => a.id !== id)
  if (id !== state.account) {
    clearCache(id)
    set({ accounts })
    await saveAccounts(accounts)
    return
  }
  // Served by the backend: sign out (the device cookie is revoked and cleared).
  if (gone.target.kind === 'origin') await api('/api/logout', { method: 'POST' }).catch(() => {})
  leave()
  clearCache()
  clearMedia()
  set({ accounts, auth: 'connecting', error: null })
  await saveAccounts(accounts)
  // Forgetting also stops the desktop app's own backend: only when that is the account that goes.
  if (!accounts.length || gone.target.kind === 'http') await forgetGateway()
  if (!accounts.length) { set({ auth: 'unpaired' }); return }
  await rememberGateway(accounts[0].target)
  await bootstrap()
}

/** Closes the open account while an invitation's key is the one connection there may be; `bootstrap` opens it again. */
export async function pauseAccount() {
  if (state.demo) await exitDemo()
  await loadPrefs()
  leave()
  set({ auth: 'connecting', error: null })
}

/** Without a sign-in of its own: the backend has to answer before it is remembered. */
const reachable = () => api('/api/sessions?limit=1')

/** Signs in to `target` next to the accounts there are; when that fails, the account from before opens again. */
async function addAccount(target: Target, name: string | undefined, signIn: () => Promise<unknown>) {
  // The app can start with a pairing link: the account from before is not open yet, maybe not even noted.
  await loadPrefs()
  const before = await activeTarget()
  if (before && !state.account) await enter(before)
  leave()
  set({ auth: 'connecting', error: null })
  const boot = boots
  try {
    await connect(target)
    await signIn()
    await rememberGateway(target)
    await enter(target, name)
    savePrefs()
    await start()
  } catch (err) {
    if (boot === boots) {
      leave()
      if (before) bootstrap()
      else set({ auth: 'unpaired', error: err instanceof Error ? err.message : String(err) })
    }
    throw err
  }
}

// ---------- startup and pairing ----------
let boots = 0 // bumped by every start and by leave(): an earlier start that is still waiting ends there
let prefsLoaded = false
let retryTimer: ReturnType<typeof setTimeout> | undefined
// Startup marks (DevTools → Performance, scripts/measure-ui.mjs): where the cold start goes.
const mark = (name: string) => { try { globalThis.performance?.mark?.(`hk:${name}`) } catch { /* not supported */ } }

async function loadPrefs() {
  if (prefsLoaded) return
  // `window` replaced `days` (0.5.1): the old default of 3 days must not stick as a filter.
  const { window, system, column, showSnoozed, showArchived, showQuickSnoozed, showBoardArchived, project, labelFilter } = JSON.parse((await AsyncStorage.getItem('hk_prefs')) || '{}') as { window?: number; system?: boolean; column?: Column; showSnoozed?: boolean; showArchived?: boolean; showQuickSnoozed?: boolean; showBoardArchived?: boolean; project?: string; labelFilter?: string[] }
  const prefs = { ...(window != null && { days: window }), ...(system != null && { system }), ...(column && { column }), showSnoozed: !!showSnoozed, showArchived: !!showArchived, showQuickSnoozed: !!showQuickSnoozed, showBoardArchived: !!showBoardArchived, project: project || DEFAULT_PROJECT, labelFilter: Array.isArray(labelFilter) ? labelFilter : [] }
  set(prefs)
  columnChosen = !!prefs.column
  prefsLoaded = true
}

export async function bootstrap() {
  mark('bootstrap')
  clearTimeout(retryTimer)
  const boot = ++boots
  await loadPrefs()
  if (state.demo) return
  mark('prefs')
  await initCache()
  mark('cache')
  const gw = await activeTarget()
  mark('target')
  if (boot !== boots) return
  if (!gw) { set({ auth: 'unpaired', accounts: await loadAccounts() }); return }
  if (state.account !== accountId(gw)) await enter(gw)
  if (boot !== boots) return
  set({ auth: 'connecting', error: null })
  try {
    await track((async () => { await connect(gw); await start() })())
  } catch (err) {
    if (boot !== boots) return
    const refused = err instanceof Unauthorized
    // Served by the backend and not signed in (yet): the sign-in on the pairing screen (pair.tsx).
    if (refused && gw.kind === 'origin') { set({ auth: 'unpaired', error: null }); return }
    set({ auth: refused ? 'refused' : 'offline', error: err instanceof Error ? err.message : String(err) })
    // Offline with the cached board on screen: keep trying quietly.
    if (!refused) retryTimer = setTimeout(() => { if (state.auth === 'offline') bootstrap() }, 15_000)
  }
}

export const unknownLink = () => t('Dieser Link ist unvollständig, oder die App kennt ihn noch nicht. Kopiere ihn noch einmal ganz oder aktualisiere die App.')

/**
 * Pairs with a link (#iroh=…&relay=…&pair=…[&base=…]): connects, redeems the one-time code, remembers the
 * gateway. With base (an agentbox: base=/hermes) the code is redeemed at {base}/api/pair/redeem, which
 * the agentbox answers, and the app talks to {base}/api/… from then on.
 */
export async function pair(link: string, name?: string) {
  const p = parsePairingLink(link)
  if (!p) throw new Error(t('Das ist kein Link einer Agentbox.'))
  if (p.unknown) throw new Error(unknownLink())
  if (state.demo) await exitDemo()
  const gateway: Target = { endpointId: p.endpointId, relayUrl: p.relayUrl, ...(p.relayToken ? { relayToken: p.relayToken } : {}), ...(p.base ? { base: p.base } : {}) }
  let person: { name: string } | undefined // only a box with a team says who the device belongs to now
  await addAccount(gateway, name, async () => {
    if (p.code) ({ person } = await api<{ person?: { name: string } }>('/api/pair/redeem', { method: 'POST', json: { code: p.code, name: deviceName() }, timeoutMs: 30_000 }))
    else await reachable()
  })
  toast(person ? t('Angemeldet als {name}', person) : t('Gerät gekoppelt'), 'success')
  trackEvent('server_paired')
}

/** Opens a box that already knows this device (it signed in, or joined). Its door reloads for a moment after letting
 *  somebody in: that is waited for. `server`: where to sign in to it, if there is such a place. */
export async function connectBox(box: Connection, server?: string) {
  if (state.demo) await exitDemo()
  const target: Target = { endpointId: box.endpointId, base: box.base, ...(box.relay && { relayUrl: box.relay.url, ...(box.relay.token && { relayToken: box.relay.token }) }) }
  const known = (await loadAccounts()).some((a) => a.id === accountId(target))
  await addAccount(target, known ? undefined : box.name, () => patient(reachable, (e) => e instanceof Superseded || (e instanceof ApiError && e.status < 500)))
  if (!server) return
  const accounts = state.accounts.map((a) => (a.id === state.account ? { ...a, server } : a))
  set({ accounts })
  await saveAccounts(accounts)
}

/** Desktop / web: a backend on this machine, reached over plain HTTP with its token (no iroh). */
export async function connectLocal(baseUrl: string, token: string, name?: string) {
  if (state.demo) await exitDemo()
  await addAccount({ kind: 'http', baseUrl: baseUrl.replace(/\/$/, ''), token }, name, reachable)
}

/**
 * Web, served by the backend (token mode): signs this browser in with the board token. The backend
 * answers with the HttpOnly device cookie; from then on every request of this page carries it.
 */
export async function signInHere(token: string) {
  if (state.demo) await exitDemo()
  try {
    await addAccount({ kind: 'origin' }, undefined, () => api('/api/login', { method: 'POST', json: { token, name: deviceName() } }))
  } catch (err) {
    throw err instanceof Unauthorized ? new Error(t('Token falsch')) : err
  }
}

/** Demo mode: the app with sample data and no backend, e.g. for a first look or an app review. */
export async function startDemo(opts: { longThread?: number; board?: number; perf?: boolean; limits?: boolean; plugins?: boolean; enable?: string[]; quick?: boolean; models?: boolean; oauth?: string; snooze?: boolean; places?: boolean; bot?: boolean; botPaused?: boolean; botSuggest?: boolean; botHeld?: boolean; botHelper?: boolean; backend?: string; variants?: Record<string, string> } = {}) {
  // The sample data is no part of the start bundle: nobody with a backend needs it.
  const { DemoBackend } = await import('./demo')
  leave()
  setCacheSpace('demo')
  clearCache()
  setDemoBackend(new DemoBackend(opts))
  set({ demo: true, auth: 'connecting', error: null })
  trackEvent('demo_started')
  await start()
}

export async function exitDemo() {
  leave()
  clearMedia()
  set({ auth: 'unpaired', accounts: await loadAccounts() })
}

/** What may stay in a browser after signing out: how the app looks, and the accounts of other boxes. Everything else
 *  the app keeps is the box's, so a new key goes unless it is named here. */
const STAYS = ['hk_car_mode', 'hk_car_tts', VOICE_KEY, HOST_DICTATION_KEY, 'hk_theme', 'hk_split', 'hk_detail_mode', 'hk_onboarded', 'hk_analytics', 'hk_app_update_later', 'hk_signin_server', 'hermes-ui.target', 'hermes-ui.accounts']

/** Ends this browser's session on the box that serves the page; nothing of the box stays behind in the browser. */
export async function signOut() {
  await disableWebPush() // the box only takes it while the session counts
  const ended = await fetch('/auth/logout', { method: 'POST' }).then((r) => r.ok, () => false)
  if (!ended) return false
  leave() // first, or a late answer is cached again
  await clearCache()
  clearMedia()
  const keys = await AsyncStorage.getAllKeys()
  await AsyncStorage.multiRemove(keys.filter((k) => /^(hk_|hermes-ui\.)/.test(k) && !STAYS.includes(k)))
  window.location.assign('/login/')
  return true
}

export async function unpair() {
  if (state.demo) return exitDemo()
  if (state.account) await removeAccount(state.account)
}

async function start() {
  const t0 = Date.now()
  // The Chat tab's feed with the board: a push or link to one of its chats must know it is one (ADR 0022).
  await Promise.all([loadSessions(true), loadQuick(true), loadPlaces(), loadMe(), dictationReady, voiceReady])
  loadPeople()
  checkSpeech()
  if (state.preferHostDictation) checkTranscription()
  if (state.showBoardArchived) loadBoardArchive(true)
  mark('sessions')
  console.log(`[agentbox-ui] board loaded in ${Date.now() - t0} ms (${Object.keys(state.sessions).length} sessions)`)
  set({ auth: 'ok' })
  connectEvents()
  loadInbox()
  loadPlugins()
  setTimeout(pruneMedia, 5000)
  if (!state.demo) { syncRemotePush(); void noteRelay() }
}

/** The box may have moved to another relay: the next connection looks for it there. */
export async function noteRelay() {
  const target = currentTarget()
  const id = state.account
  if (!target || !('endpointId' in target)) return
  const used = await api<{ json: { relay: { url: string; token?: string } | null } }>('/api/box/relay/get').then((r) => r.json, () => null) // null: a box from before it, or no box
  if (!used || state.account !== id) return
  const { relayUrl: _url, relayToken: _token, ...rest } = target
  const next: Target = { ...rest, ...(used.relay && { relayUrl: used.relay.url, ...(used.relay.token && { relayToken: used.relay.token }) }) }
  if (next.relayUrl === target.relayUrl && next.relayToken === target.relayToken) return
  const accounts = upsertAccount(state.accounts, next)
  set({ accounts })
  await Promise.all([rememberGateway(next), saveAccounts(accounts)])
  // A relay with an access key lets only connections in that were opened with it.
  if (next.relayToken !== target.relayToken) await connect(next).catch(() => {})
}

// ---------- loading ----------
// The board loads in pages (newest activity first). A reload fetches the first page again; once older
// pages were scrolled in, it merges by id and keeps everything loaded (and the cursor), so live
// refreshes never drop them and no row between the pages goes missing. A filter change starts over.
type Page = { sessions: Session[]; nextCursor?: string | null; gateway: boolean; archivedCount?: number }
const PAGE = 50
const sessionsUrl = (before?: string) => `/api/sessions?limit=${PAGE}&system=${state.system ? 1 : 0}&project=${encodeURIComponent(state.project)}${state.days ? `&days=${state.days}` : ''}${before ? `&before=${encodeURIComponent(before)}` : ''}`
let paged = false // a later page was loaded since the last reset
let generation = 0 // bumped by a filter change: answers to older requests are dropped

/** quiet: a background refresh (live catch-up, foreground resume) that does not show the progress bar. */
export async function loadSessions(throwing = false, reset = false, quiet = false) {
  const gen = reset ? ++generation : generation
  if (reset) paged = false
  try {
    const page = await track(api<Page>(sessionsUrl()), quiet)
    if (gen !== generation) return true
    const first = Object.fromEntries(page.sessions.map((s) => [s.id, s]))
    set((st) => paged
      ? { gateway: page.gateway, sessions: reuse(st.sessions, { ...st.sessions, ...first }), boardAt: Date.now() }
      : { gateway: page.gateway, sessions: reuse(st.sessions, first), nextCursor: page.nextCursor ?? null, boardAt: Date.now() })
    if (page.archivedCount != null) setArchiveCount(page.archivedCount)
    persistBoard()
    pickColumn(page.sessions)
    return true
  } catch (err) {
    if (throwing) throw err
    handle(err, true)
    return false
  }
}

/** Next older page (infinite scroll at the end of a column). */
export async function loadMore() {
  const cursor = state.nextCursor
  if (!cursor || state.loadingMore || state.demo) return
  const gen = generation
  set({ loadingMore: true })
  try {
    const page = await track(api<Page>(sessionsUrl(cursor)))
    if (gen !== generation) return
    paged = true
    set((st) => ({ sessions: { ...Object.fromEntries(page.sessions.map((s) => [s.id, s])), ...st.sessions }, nextCursor: page.nextCursor ?? null }))
    persistBoard()
  } catch (err) { handle(err, true) } finally { if (gen === generation) set({ loadingMore: false }) }
}

// Until the user picked a column: Waiting when something there needs an answer (like the web UI),
// otherwise the first one with cards (Doing, Waiting, New, Done).
function pickColumn(sessions: Session[]) {
  if (columnChosen) return
  if (carMode()) { set({ column: 'waiting' }); return }
  const attention = sessions.some((s) => s.column === 'waiting' && s.pending?.length)
  const first = attention ? 'waiting' : (['doing', 'waiting', 'new', 'done'] as Column[]).find((c) => sessions.some((s) => s.column === c))
  if (first) set({ column: first })
}
/** A new box has no chats yet, only its open setup steps as cards (lib/box-setup.ts): the phone starts where they are. */
export function showNewColumn() {
  if (!columnChosen && !Object.keys(state.sessions).length) set({ column: 'new' })
}

let columnChosen = false
/** Project and label filter belong to an account: back there, they are as they were (show). */
const savePlace = () => writeCache('place', { project: state.project, labelFilter: state.labelFilter, personFilter: state.personFilter })
function savePrefs() {
  if (state.account) savePlace()
  return AsyncStorage.setItem('hk_prefs', JSON.stringify({ window: state.days, system: state.system, column: state.column, showSnoozed: state.showSnoozed, showArchived: state.showArchived, showQuickSnoozed: state.showQuickSnoozed, showBoardArchived: state.showBoardArchived, project: state.project, labelFilter: state.labelFilter }))
}
export async function setPrefs(patch: Partial<Pick<State, 'days' | 'system' | 'column' | 'showSnoozed' | 'showArchived' | 'showQuickSnoozed' | 'showBoardArchived' | 'project' | 'labelFilter' | 'personFilter'>>) {
  if (patch.column) columnChosen = true
  // Another project: its own cards, and the label filter starts empty (labels belong to one project).
  const otherProject = patch.project != null && patch.project !== state.project
  set(otherProject ? { ...patch, labelFilter: [] } : patch)
  if (patch.showBoardArchived) loadBoardArchive()
  await savePrefs()
  if ('days' in patch || 'system' in patch || otherProject) { set({ sessions: {}, nextCursor: null, loadingMore: false }); loadSessions(false, true) }
}
export const setTab = (tab: Tab) => { if (tab !== state.tab) perfStart(`tab:${tab}`); set({ tab }); if (tab === 'inbox') { loadInbox(); if (state.inboxView === 'heute') loadHeute() }; if (tab === 'chat') loadQuick(true) }
/** Switches the Inbox tab's own view (Verlauf / Heute); e.g. the Heute view's "needs you" row opens Verlauf's pane. */
export const setInboxView = (view: 'verlauf' | 'heute') => { set({ inboxView: view }); if (view === 'heute') loadHeute() }
/** The Heute view's Hermes data (each a CLI call on the backend): only fetched while that view is shown. */
const loadHeute = () => { loadKanbanStats(); loadRoutines(); loadKanbanActive() }

// ---------- projects and labels (ADR 0038) ----------
/** Whether a card belongs on this board: its project is the board's (cards of an older backend carry none). */
export const inProject = (s: Session) => !s.project || s.project === state.project

/** Projects, labels and bot profiles; an older backend without them answers 404: none (one board as before). */
export async function loadPlaces() {
  try { applyPlaces(await api<Places>('/api/projects')) } catch (err) { if (!(err instanceof ApiError && err.status === 404)) console.warn('places', err) }
}
function applyPlaces(places: Places) {
  if (!Array.isArray(places?.projects) || !Array.isArray(places.labels)) return
  set({ places })
  // The board's project is gone (archived): back to Default. Filters on labels that are gone are dropped.
  if (!places.projects.some((p) => p.id === state.project)) setPrefs({ project: DEFAULT_PROJECT })
  else if (state.labelFilter.some((id) => !places.labels.some((l) => l.id === id))) setPrefs({ labelFilter: state.labelFilter.filter((id) => places.labels.some((l) => l.id === id)) })
}
const placesCall = async (path: string, method: 'POST' | 'PATCH' | 'DELETE', json?: object) => {
  const r = await api<Places & { project?: { id: string }; label?: Label }>(path, { method, json })
  applyPlaces(r)
  return r
}
export const createProject = (name: string, folder?: string) => placesCall('/api/projects', 'POST', { name, ...(folder ? { folder } : {}) })
export const renameProject = (id: string, name: string) => placesCall(`/api/projects/${encodeURIComponent(id)}`, 'PATCH', { name })
export const archiveProject = (id: string) => placesCall(`/api/projects/${encodeURIComponent(id)}`, 'DELETE')
/** `other` becomes part of the project `id`: its cards, labels and folders go along (ADR 0051). */
export const joinProject = (id: string, other: string) => placesCall(`/api/projects/${encodeURIComponent(id)}/join`, 'POST', { project: other })
/** One folder of a project becomes a project of its own. */
export const splitProject = (id: string, folder: string) => placesCall(`/api/projects/${encodeURIComponent(id)}/split`, 'POST', { folder })
export const createLabel = (l: { project: string; name: string; color: LabelColor; profile: string | null }) => placesCall('/api/labels', 'POST', l)
export const updateLabel = (id: string, patch: Partial<Pick<Label, 'name' | 'color' | 'profile'>>) => placesCall(`/api/labels/${encodeURIComponent(id)}`, 'PATCH', patch)
export const deleteLabel = (id: string) => placesCall(`/api/labels/${encodeURIComponent(id)}`, 'DELETE')
/** The labels of the board's project, oldest first. */
export const projectLabels = (st: State = state) => (st.places?.labels || []).filter((l) => l.project === st.project)
export const labelOf = (st: State, id: string | undefined) => (id ? st.places?.labels.find((l) => l.id === id) : undefined)
/** Sets or (null) clears a card's label; the card comes back with it. */
export async function setCardLabel(id: string, label: string | null) {
  try {
    const { session } = await api<{ session: Session }>(`/api/sessions/${encodeURIComponent(id)}/label`, { method: 'PUT', json: { label } })
    if (session) upsert(session)
  } catch (err) { handle(err) }
}
export const toggleLabelFilter = (id: string) => setPrefs({ labelFilter: state.labelFilter.includes(id) ? state.labelFilter.filter((x) => x !== id) : [...state.labelFilter, id] })

// ---------- plugins ----------
/** The plugin catalog; an older backend without plugins answers 404, which means: none. */
export async function loadPlugins() {
  try {
    const r = await api<PluginList>('/api/plugins')
    const plugins = Array.isArray(r?.plugins) ? r.plugins : []
    set({ plugins })
    writeCache('plugins', plugins, 500)
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) { set({ plugins: [] }); return }
    handle(err, true)
  }
}
/** A plugin after a change (PUT /api/plugins/:id) replaces its entry. */
export function putPlugin(p: PluginInfo) {
  set((st) => ({ plugins: st.plugins.some((x) => x.id === p.id) ? st.plugins.map((x) => (x.id === p.id ? p : x)) : [...st.plugins, p] }))
  writeCache('plugins', state.plugins, 500)
}
const bumpPlugin = (id: string) => set((st) => ({ pluginRev: { ...st.pluginRev, [id]: (st.pluginRev[id] || 0) + 1 } }))
/** Opens the inbox at one entry (expanded, scrolled to); the inbox clears the focus once it is shown. */
export const focusInboxItem = (id: string | null) => { set({ inboxFocus: id }); if (id) setTab('inbox') }

// Archive / restore requests in flight (id -> the archivedAt asked for): a card from an answer sent before them
// (a thread refresh, a live event) must not undo the move on screen; the request's own answer settles it.
const archiving = new Map<string, number | undefined>()
const withArchiving = <T extends Session>(s: T): T => (archiving.has(s.id) ? { ...s, archivedAt: archiving.get(s.id) } : s)

// A Chat-tab session never lands in `sessions` (the board): its card goes to the feed entry, or to `quick.cards`.
// An archived card (ADR 0028) goes to the board's archive; restored or back through new activity, it moves over.
function upsert(card: Session) {
  if (card.quick) { putQuick(card); return }
  // A plugin item's own chat (ADR 0046) is on no list: its card only for the item's detail (sessionOf).
  if (card.itemChat) { set((st) => ({ elsewhere: { ...st.elsewhere, [card.id]: card } })); return }
  // A card of another project (a live update, a label or project change elsewhere) is not on this board.
  if (!inProject(card)) {
    set((st) => { const sessions = { ...st.sessions }; delete sessions[card.id]; return { sessions, elsewhere: { ...st.elsewhere, [card.id]: card } } })
    return
  }
  const s = withArchiving(card)
  set((st) => {
    if (!s.archivedAt && !st.boardArchive.items[s.id]) return { sessions: { ...st.sessions, [s.id]: s } }
    const sessions = { ...st.sessions }
    const items = { ...st.boardArchive.items }
    if (s.archivedAt) { delete sessions[s.id]; items[s.id] = s } else { delete items[s.id]; sessions[s.id] = s }
    return { sessions, boardArchive: { ...st.boardArchive, items } }
  })
  persistBoard()
}
function remove(id: string) {
  set((st) => {
    const sessions = { ...st.sessions }
    delete sessions[id]
    const items = { ...st.quick.items }
    delete items[id]
    const cards = { ...st.quick.cards }
    delete cards[id]
    const elsewhere = { ...st.elsewhere }
    delete elsewhere[id]
    const archived = { ...st.boardArchive.items }
    delete archived[id]
    return { sessions, elsewhere, quick: { ...st.quick, items, cards }, boardArchive: { ...st.boardArchive, items: archived } }
  })
  persistBoard()
}

// ---------- Chat tab (ADR 0022) ----------
// Ids known to be Chat-tab sessions (feed, SSE, inbox entries, search hits): they open in the Chat tab.
const quickIds = new Set<string>()
export const markQuick = (id: string | null | undefined) => { if (id) quickIds.add(id) }
export const isQuick = (id: string | null | undefined) => !!id && (quickIds.has(id) || !!state.quick.items[id] || !!state.quick.cards[id])
/** The card of a chat, board or Chat tab (the thread pane shows both). */
export const sessionOf = (st: State, id: string): Session | undefined => st.sessions[id] ?? st.boardArchive.items[id] ?? st.quick.items[id] ?? st.quick.cards[id] ?? st.elsewhere[id]

/** A full feed entry replaces its own; a bare card (thread refresh, answer) updates the entry or `cards`. */
function putQuick(entry: Session | QuickChat) {
  const s = withArchiving(entry)
  markQuick(s.id)
  set((st) => {
    const prev = st.quick.items[s.id]
    if ('message' in s) return { quick: { ...st.quick, items: { ...st.quick.items, [s.id]: s } } }
    if (prev) return { quick: { ...st.quick, items: { ...st.quick.items, [s.id]: { ...prev, ...s, quick: true } } } }
    return { quick: { ...st.quick, cards: { ...st.quick.cards, [s.id]: s } } }
  })
  persistQuick()
}

type QuickPage = { items: QuickChat[]; nextCursor: string | null; profile: QuickProfile; gateway: boolean }
const QUICK_PAGE = 50
let quickPaged = false // an older page of the feed was loaded
/** The feed's newest page; merges into what is loaded (older pages scrolled in stay). An older backend: 404, empty feed. */
export async function loadQuick(quiet = false) {
  try {
    const r = await track(api<QuickPage>(`/api/quick?limit=${QUICK_PAGE}`), quiet)
    r.items.forEach((x) => markQuick(x.id))
    // Like the board: once older pages were scrolled in, the newest page merges in and the cursor stays.
    set((st) => {
      const fresh = Object.fromEntries(r.items.map((x) => [x.id, x]))
      const keep = Object.fromEntries(Object.entries(st.quick.items).filter(([id]) => quickPaged || id.startsWith('local:')))
      return { quick: { ...st.quick, items: reuse(st.quick.items, { ...keep, ...fresh }), nextCursor: quickPaged ? st.quick.nextCursor : r.nextCursor, profile: r.profile, loaded: true } }
    })
    persistQuick()
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) { set((st) => ({ quick: { ...st.quick, loaded: true } })); return }
    set((st) => ({ quick: { ...st.quick, loaded: true } }))
    handle(err, true)
  }
}

/** Older messages of the feed (scrolled to its top). */
export async function loadMoreQuick() {
  const cursor = state.quick.nextCursor
  if (!cursor || state.quick.loadingMore) return
  set((st) => ({ quick: { ...st.quick, loadingMore: true } }))
  try {
    const r = await track(api<QuickPage>(`/api/quick?limit=${QUICK_PAGE}&before=${encodeURIComponent(cursor)}`))
    r.items.forEach((x) => markQuick(x.id))
    quickPaged = true
    set((st) => ({ quick: { ...st.quick, items: { ...Object.fromEntries(r.items.map((x) => [x.id, x])), ...st.quick.items }, nextCursor: r.nextCursor } }))
    persistQuick()
  } catch (err) { handle(err, true) } finally { set((st) => ({ quick: { ...st.quick, loadingMore: false } })) }
}

let localId = 0
/**
 * A message in the Chat tab: its own Hermes session (POST /api/quick). It shows at once as "sending";
 * the backend's entry replaces it. Returns the entry, or null when it was not delivered (the composer
 * keeps the text).
 */
export async function sendQuick(msg: OutgoingMessage): Promise<QuickChat | null> {
  const id = `local:${++localId}`
  const ts = Date.now() / 1000
  const text = msg.text || (msg.audio ? t('🎙 Sprachnachricht …') : '')
  const placeholder: QuickChat = {
    id, title: text.slice(0, 70), source: 'chat', system: false, column: 'doing', autoColumn: 'doing', override: false, running: true,
    activity: '', initialPrompt: text, createdAt: ts, updatedAt: ts, messageCount: 0, test: false, pending: [], agents: [], agentNote: '',
    quick: true, message: { text, ts, attachments: [], outbox: { id: null, status: 'sending' } }, replies: 0, lastReplyAt: null, participants: [],
  }
  set((st) => ({ quick: { ...st.quick, items: { ...st.quick.items, [id]: placeholder } } }))
  const drop = () => set((st) => { const items = { ...st.quick.items }; delete items[id]; return { quick: { ...st.quick, items } } })
  try {
    const { item } = await api<{ item: QuickChat }>('/api/quick', { method: 'POST', json: e2eTest ? { ...msg, test: true } : msg, timeoutMs: msg.audio ? 300_000 : 120_000 })
    drop()
    putQuick(item)
    trackEvent('chat_started', { tab: 'chat', ...messageKind(msg) })
    return item
  } catch (err) {
    drop()
    if (err instanceof Unauthorized) { handle(err); return null }
    toast(`${t('Nachricht nicht zugestellt')}: ${err instanceof Error ? err.message : String(err)}`, 'error')
    return null
  }
}

// ---------- thread ----------
function withPending(id: string, messages: ThreadMessage[]) {
  const p = state.pendingFirst
  if (!p || p.id !== id) return messages
  if (messages.some((m) => m.role === 'user')) { set({ pendingFirst: null }); return messages }
  return [{ role: 'user' as const, text: p.text, ts: p.ts }, ...messages]
}

/**
 * Opens a thread with what the cache has (rendered in the first frame), then refreshes it.
 * `highlight`: a search hit's message id; the thread loads back to it (?around=) and the pane scrolls
 * to it and marks it.
 */
export async function openThread(id: string | null, opts: { highlight?: number } = {}) {
  const highlight = id && opts.highlight != null ? { id, msgId: opts.highlight } : null
  if (id && id === state.openId) {
    if (!highlight) { refreshThread(id, true); return }
    set({ highlight })
    // Not loaded yet: a fresh window back to the hit replaces the loaded one.
    const loaded = state.messages.some((m) => m.id === highlight.msgId)
    if (!loaded) loadedThread = null
    await refreshThread(id, true, loaded ? undefined : highlight.msgId)
    return
  }
  const cached = id ? readCache<ThreadMessage[]>(threadKey(id))?.data : undefined
  loadedThread = null
  set({ openId: id, openedFromDraft: null, messages: id && cached ? withPending(id, cached) : [], loadingThread: !!id && !cached, hasMoreOlder: false, loadingOlder: false, highlight, streaming: state.streaming?.id === id ? state.streaming : null })
  // A card back from a snooze is "back" until it is opened (ADR 0026).
  const card = id ? sessionOf(state, id) : undefined
  if (id && card?.returnedAt && canChangeCard(card)) unsnooze(id, { quiet: true })
  // Only a thread without a cached copy shows the progress bar (and the pane's spinner) while it loads.
  if (id) await refreshThread(id, !!cached, highlight?.msgId)
}

export const clearHighlight = () => { if (state.highlight) set({ highlight: null }) }

// The thread whose first window has landed (openThread resets it): until then a fresh window replaces
// whatever is there (a cached copy) and its hasMore counts.
let loadedThread: string | null = null

/** A window from the backend (thread refresh, send, outbox action) into the open thread, or the cache. */
function applyWindow(id: string, messages: ThreadMessage[], hasMore: boolean) {
  if (state.openId !== id) { persistThread(id, messages); return }
  const first = loadedThread !== id
  loadedThread = id
  const w = mergeWindow(state.messages, messages, hasMore, { first, hasMoreOlder: state.hasMoreOlder })
  set({ messages: withPending(id, w.messages), hasMoreOlder: w.hasMoreOlder, loadingThread: false })
  persistThread(id, state.messages)
}

/**
 * quiet: a background refresh (live reload events, catch-up, prefetch) without the progress bar.
 * The deadline bounds a hung transport: the pane's spinner (loadingThread) always ends.
 * around: a message id the window has to reach back to (a search hit).
 */
export async function refreshThread(id: string, quiet = false, around?: number) {
  try {
    const q = around != null ? `?around=${around}` : ''
    const { session, messages, hasMore } = await track(deadline(api<{ session: Session; messages: ThreadMessage[]; hasMore?: boolean }>(`/api/sessions/${encodeURIComponent(id)}${q}`)), quiet)
    upsert(session)
    // An inbox notification may still point at the draft this chat started from.
    if (session.id !== id && id.startsWith('draft:') && state.openId === id) set({ openId: session.id, openedFromDraft: id })
    applyWindow(session.id, messages, !!hasMore)
    return true
  } catch (err) {
    // Another thread opened meanwhile: its own request ends its spinner (openThread reset it if cached).
    if (state.openId === id) set({ loadingThread: false })
    if (carMode() && err instanceof ApiError && err.status === 404) {
      // A deleted thread has no permissions left to revalidate.
      remove(id)
      return true
    }
    handle(err, true)
    return false
  }
}

/**
 * Scrolled to the top of the open thread: fetch the next older page and prepend it. The list keeps
 * the visible messages where they are; `beforePrepend` runs right before the page lands, when what the
 * user sees is final (they may have scrolled while it loaded).
 */
export async function loadOlderMessages(id: string, beforePrepend?: () => void) {
  if (state.openId !== id || state.loadingOlder || !state.hasMoreOlder) return
  const oldest = oldestId(state.messages)
  if (oldest == null) return
  set({ loadingOlder: true })
  try {
    const { messages, hasMore } = await deadline(api<{ messages: ThreadMessage[]; hasMore: boolean }>(`/api/sessions/${encodeURIComponent(id)}/messages?before=${oldest}`))
    // Another thread, or a refresh replaced the window meanwhile: this page no longer joins up.
    if (state.openId !== id || oldestId(state.messages) !== oldest) { if (state.openId === id) set({ loadingOlder: false }); return }
    beforePrepend?.()
    set({ messages: prependPage(state.messages, messages), hasMoreOlder: hasMore, loadingOlder: false })
  } catch (err) {
    if (state.openId === id) set({ loadingOlder: false })
    handle(err, true)
  }
}

/** Long-press / warm-up: loads a thread into the cache without opening it. */
export function prefetchThread(id: string) {
  if (!readCache(threadKey(id))) refreshThread(id, true)
}

// Automated E2E runs mark their chats as "TEST · …" (web: localStorage hk_e2e_test). Dev builds only:
// start Metro with EXPO_PUBLIC_E2E_TEST=1.
const e2eTest = __DEV__ && process.env.EXPO_PUBLIC_E2E_TEST === '1'

/** What kind of message it was for analytics: counts and flags only, never its text, title, model or files. */
const messageKind = (msg: OutgoingMessage) => ({ voice: !!msg.audio, images: msg.images.length, files: msg.files?.length ?? 0, demo: state.demo })

export async function createWorkspaceCard(provider: string, workspaceId: string, project: string) {
  const { session } = await api<{ session: Session }>('/api/agent-workspaces', {
    method: 'POST', json: { provider, workspaceId, project },
  })
  upsert(session)
  if (project !== state.project) await setPrefs({ project })
  return session
}

export async function createChat(msg: OutgoingMessage) {
  if (carOffline()) throw new Error(t('Offline'))
  const body = { project: state.project, ...msg }
  const { session } = await api<{ session: Session }>('/api/sessions', { method: 'POST', json: e2eTest ? { ...body, test: true } : body, timeoutMs: 120_000 })
  upsert(session)
  trackEvent('chat_started', { tab: 'board', draft: !!msg.draft, ...messageKind(msg) })
  if (!msg.draft) set({ pendingFirst: { id: session.id, text: msg.text || (msg.audio ? '🎙 Sprachnachricht …' : ''), ts: Date.now() / 1000 } })
  return session
}

export async function sendMessage(id: string, msg: OutgoingMessage) {
  if (carOffline()) return null
  let res: { session: Session; messages?: ThreadMessage[]; hasMore?: boolean; voice?: { transcribed: boolean; error?: string }; command?: CommandAnswer }
  try {
    // A voice message is transcribed before it is sent: give Hermes' speech-to-text time.
    res = await api(`/api/sessions/${encodeURIComponent(id)}/messages`, { method: 'POST', json: msg, timeoutMs: msg.audio ? 300_000 : 120_000 })
  } catch (err) {
    if (err instanceof Unauthorized) { handle(err); return null }
    toast(`${t('Nachricht nicht zugestellt')}: ${err instanceof Error ? err.message : String(err)}`, 'error')
    refreshThread(id, true)
    return null
  }
  set({ commandAnswer: res.command ? { ...res.command, sessionId: id } : null })
  trackEvent('message_sent', { handoff: !!msg.handoff, ...messageKind(msg) })
  if (res.voice && !res.voice.transcribed) toast(`${t('Sprachnachricht nicht transkribiert – als Audiodatei gesendet')}${res.voice.error ? `: ${res.voice.error}` : ''}`, 'error')
  if (res.session && res.session.id !== id) { remove(id); upsert(res.session); return res.session.id }
  if (res.session) upsert(res.session)
  if (res.messages) applyWindow(id, res.messages, !!res.hasMore)
  return id
}
/** What the composer keeps after `sendMessage`: everything when no answer came, the attachments a command did not take. */
export const keptAfterSend = (id: string): 'all' | 'attachments' | null => {
  const answer = state.commandAnswer?.sessionId === id ? state.commandAnswer : null
  return answer?.unanswered ? 'all' : answer?.attachmentsUnused ? 'attachments' : null
}

/** Whether a session is a plugin item's own chat (ADR 0046): shown only in the item's detail. */
export const isItemChat = (id: string | null | undefined) => !!itemChatTarget(id)
/** The plugin item a session's own chat belongs to (its card, an inbox entry or an open request says so), or null. */
export function itemChatTarget(id: string | null | undefined): { plugin: string; item: string } | null {
  if (!id) return null
  const card = state.elsewhere[id]?.itemChat
  if (card) return card
  const x = [...state.inbox.open, ...state.inbox.items].find((e) => e.sessionId === id && 'itemChat' in e && e.itemChat) as { plugin?: string; pluginItem?: string } | undefined
  return x?.plugin && x.pluginItem ? { plugin: x.plugin, item: x.pluginItem } : null
}

/**
 * A message in a plugin item's own chat (ADR 0046): the plugin adds what the chat needs to know (the first one opens
 * the hidden session). `go`: the item's Go button; `input`: the detail's unsent edits (draft, ticks, feedback).
 * Returns the session id, or null when it was not delivered (the composer keeps the message).
 */
export async function sendItemChat(plugin: string, item: string, msg: OutgoingMessage & { go?: boolean; input?: Record<string, unknown> }) {
  let res: { sessionId: string; session?: Session; messages?: ThreadMessage[]; hasMore?: boolean; voice?: { transcribed: boolean; error?: string } }
  try {
    res = await api(`/api/plugins/${encodeURIComponent(plugin)}/items/${encodeURIComponent(item)}/chat?lang=${lang}`, { method: 'POST', json: msg, timeoutMs: msg.audio ? 300_000 : 120_000 })
  } catch (err) {
    if (err instanceof Unauthorized) { handle(err); return null }
    toast(`${t('Nachricht nicht zugestellt')}: ${err instanceof Error ? err.message : String(err)}`, 'error')
    return null
  }
  if (res.voice && !res.voice.transcribed) toast(`${t('Sprachnachricht nicht transkribiert – als Audiodatei gesendet')}${res.voice.error ? `: ${res.voice.error}` : ''}`, 'error')
  if (res.session) upsert(res.session)
  if (state.openId !== res.sessionId) await openThread(res.sessionId)
  if (res.messages) applyWindow(res.sessionId, res.messages, !!res.hasMore)
  return res.sessionId
}

export async function respond(id: string, body: { promptId: string; choice?: string; answer?: string; answers?: string[] }) {
  if (carOffline()) return false
  try {
    const res = await api<{ session: Session }>(`/api/sessions/${encodeURIComponent(id)}/respond`, { method: 'POST', json: body })
    if (res.session) upsert(res.session)
    loadInbox(true)
    return true
  } catch (err) { handle(err); refreshThread(id, true); return false }
}

/** Puts somebody in charge of a card or feed entry, or nobody (null). */
export async function assignCard(id: string, person: string | null) {
  try {
    const res = await api<{ session: Session; item?: QuickChat }>(`/api/sessions/${encodeURIComponent(id)}/assign`, { method: 'POST', json: { person } })
    if (res.item) putQuick(res.item)
    else upsert(res.session)
    return true
  } catch (err) { handle(err); return false }
}

export async function interrupt(id: string) {
  if (carOffline()) return
  try { await api(`/api/sessions/${encodeURIComponent(id)}/interrupt`, { method: 'POST' }); toast(t('Stopp gesendet')) } catch (err) { handle(err) }
}

export async function setColumn(id: string, column: Column | 'auto') {
  if (carOffline()) return
  try {
    const res = await api<{ session: Session | null; removed?: string; replaced?: string }>(`/api/sessions/${encodeURIComponent(id)}/column`, { method: 'POST', json: { column } })
    if (res.removed || res.replaced) remove((res.removed || res.replaced)!)
    if (res.session) upsert(res.session)
  } catch (err) { handle(err); loadSessions(false, false, true) }
}

// ---------- snooze (board, Chat tab) and archive (Chat tab), ADR 0026 / 0027 ----------
const snoozePath = (id: string) => `/api/${isQuick(id) ? 'quick' : 'sessions'}/${encodeURIComponent(id)}/snooze`
/**
 * Snoozes a card or feed entry until `until` (a Date in the device's time zone; sent as unix seconds). An
 * archived feed entry is restored by it (ADR 0027). Undo in the toast puts back what was before.
 */
export async function snooze(id: string, until: Date, { undo = true } = {}) {
  const prev = sessionOf(state, id)?.snoozedUntil
  const wasArchived = !!sessionOf(state, id)?.archivedAt
  try {
    const res = await api<{ session: Session; item?: QuickChat }>(snoozePath(id), { method: 'PUT', json: { until: Math.round(until.getTime() / 1000) } })
    if (res.item) putQuick(res.item)
    else if (res.session) upsert(res.session)
    if (undo) toastAction(t('Gesnoozt bis {when}', { when: atTime(until.getTime() / 1000) }), 'success', { label: t('Rückgängig'), run: () => {
      if (wasArchived) archiveCard(id, true, { undo: false })
      else if (prev) snooze(id, new Date(prev * 1000), { undo: false })
      else unsnooze(id, { quiet: true })
    } })
    return true
  } catch (err) { handle(err); return false }
}
/** Ends a snooze by hand; also drops the "back" mark (quiet: when a card or feed entry that came back is opened). */
export async function unsnooze(id: string, { quiet = false } = {}) {
  const quick = isQuick(id)
  try {
    const res = await api<{ session: Session; item?: QuickChat }>(snoozePath(id), { method: 'DELETE' })
    if (res.item) putQuick(res.item)
    else if (res.session) upsert(res.session)
    if (!quiet) toast(quick ? t('Wieder im Chat') : t('Wieder auf dem Board'), 'success')
  } catch (err) { handle(err, quiet) }
}
/** Archives (or restores) a Chat-tab entry; the toast offers the way back. Archiving ends a snooze (ADR 0027). */
export async function archiveQuick(id: string, archived = true, { undo = true } = {}) {
  // At once in the feed; the backend's entry replaces it.
  const before = state.quick.items[id]
  const until = before?.snoozedUntil
  const at = archived ? Date.now() / 1000 : undefined
  archiving.set(id, at)
  if (before) set((st) => ({ quick: { ...st.quick, items: { ...st.quick.items, [id]: { ...before, archivedAt: at, ...(archived && { snoozedUntil: undefined, returnedAt: undefined }) } } } }))
  try {
    const { item } = await api<{ item: QuickChat }>(`/api/quick/${encodeURIComponent(id)}/archive`, { method: archived ? 'PUT' : 'DELETE' }).finally(() => archiving.delete(id))
    putQuick(item)
    // Undoing the archive of a snoozed entry snoozes it again (while its time is still ahead).
    const resnooze = archived && until && until * 1000 > Date.now() + 60_000
    if (undo) toastAction(archived ? t('Archiviert') : t('Wiederhergestellt'), 'success', { label: t('Rückgängig'), run: () => { if (resnooze) snooze(id, new Date(until * 1000), { undo: false }); else archiveQuick(id, !archived, { undo: false }) } })
  } catch (err) {
    if (before) set((st) => ({ quick: { ...st.quick, items: { ...st.quick.items, [id]: before } } }))
    handle(err)
  }
}

// ---------- the board's archive (ADR 0028) ----------
const ARCHIVE_PAGE = 200
const setArchiveCount = (count: number) => set((st) => (st.boardArchive.count === count ? {} : { boardArchive: { ...st.boardArchive, count } }))
const bumpArchiveCount = (d: number) => set((st) => ({ boardArchive: { ...st.boardArchive, count: Math.max(0, st.boardArchive.count + d) } }))

/** The archived cards (the newest ARCHIVE_PAGE), for the board's filter. An older backend: 404, no archive. */
export async function loadBoardArchive(quiet = false) {
  try {
    const r = await track(api<{ sessions: Session[]; archivedCount: number }>(`/api/board/archive?limit=${ARCHIVE_PAGE}`), quiet)
    // A card new activity brought back while the list was read comes without the mark: on the board.
    const back = r.sessions.filter((s) => !s.archivedAt)
    set((st) => ({ boardArchive: { items: Object.fromEntries(r.sessions.filter((s) => s.archivedAt).map((s) => [s.id, s])), count: r.archivedCount, loaded: true } }))
    back.forEach(upsert)
  } catch (err) {
    set((st) => ({ boardArchive: { ...st.boardArchive, loaded: true } }))
    if (!(err instanceof ApiError && err.status === 404)) handle(err, true)
  }
}

/** A card as archived (or not) right away; the backend's card replaces it. */
const markArchived = (s: Session, archived: boolean, at = Date.now() / 1000) =>
  upsert({ ...s, archivedAt: archived ? at : undefined, ...(archived && { snoozedUntil: undefined, returnedAt: undefined }) })

/**
 * Archives (or restores) a card; a Chat-tab entry goes through archiveQuick. The toast offers the way back;
 * archiving ends a snooze, and undoing that snoozes the card again (while its time is still ahead).
 */
export async function archiveCard(id: string, archived = true, { undo = true } = {}) {
  if (isQuick(id)) return archiveQuick(id, archived, { undo })
  const before = sessionOf(state, id)
  const until = before?.snoozedUntil
  const changes = !!before && !!before.archivedAt !== archived
  const at = Date.now() / 1000
  archiving.set(id, archived ? at : undefined)
  if (before) markArchived(before, archived, at)
  if (changes) bumpArchiveCount(archived ? 1 : -1)
  try {
    const { session } = await api<{ session: Session }>(`/api/sessions/${encodeURIComponent(id)}/archive`, { method: archived ? 'PUT' : 'DELETE' }).finally(() => archiving.delete(id))
    upsert(session)
    const resnooze = archived && until && until * 1000 > Date.now() + 60_000
    if (undo) toastAction(archived ? t('Archiviert') : t('Wiederhergestellt'), 'success', { label: t('Rückgängig'), run: () => { if (resnooze) snooze(id, new Date(until * 1000), { undo: false }); else archiveCard(id, !archived, { undo: false }) } })
  } catch (err) {
    if (before) upsert(before)
    if (changes) bumpArchiveCount(archived ? -1 : 1)
    handle(err)
  }
}

/** "Archive all" in Done's header: these cards in one call (POST /api/board/archive); the toast undoes it, also in one. */
export async function archiveCards(ids: string[], archived = true, { undo = true } = {}) {
  const before = ids.map((id) => state.sessions[id] ?? state.boardArchive.items[id]).filter((s): s is Session => !!s)
  if (!ids.length) return
  const at = Date.now() / 1000
  ids.forEach((id) => archiving.set(id, archived ? at : undefined))
  before.forEach((s) => markArchived(s, archived, at))
  try {
    const r = await api<{ ids: string[]; sessions: Session[]; archivedCount: number }>(`/api/board/${archived ? 'archive' : 'restore'}`, { method: 'POST', json: { ids } })
      .finally(() => ids.forEach((id) => archiving.delete(id)))
    r.sessions.forEach(upsert)
    setArchiveCount(r.archivedCount)
    const n = r.ids.length
    if (undo && n) toastAction(archived ? t('{n} archiviert', { n }) : t('{n} wiederhergestellt', { n }), 'success', { label: t('Rückgängig'), run: () => archiveCards(r.ids, !archived, { undo: false }) })
  } catch (err) {
    before.forEach(upsert)
    handle(err)
  }
}

export async function retryOutbox(sessionId: string, outboxId: string, retry = true) {
  try {
    const res = await api<{ session: Session; messages: ThreadMessage[]; hasMore?: boolean }>(`/api/outbox/${outboxId}${retry ? '/retry' : ''}`, { method: retry ? 'POST' : 'DELETE' })
    if (res.session) upsert(res.session)
    applyWindow(sessionId, res.messages, !!res.hasMore)
  } catch (err) { handle(err); refreshThread(sessionId, true) }
}

/** The skills and commands a chat can run: the menu behind "/". */
export const slashCommands = async (id: string) => (await api<{ commands: SlashCommand[] }>(`/api/sessions/${encodeURIComponent(id)}/commands`)).commands
export const closeCommandAnswer = () => set({ commandAnswer: null })

/** The "new chat" model picker's list (Hermes' model.options; 503 while the gateway is offline). */
export async function modelOptions() {
  return api<ModelOptions>('/api/models', { timeoutMs: 70_000 })
}

/** Settings → Usage: what the assistant used in the last `days` days. */
export const saveSpendLimit = (limit: number | null) => api<{ month: SpendMonth }>('/api/usage', { method: 'PUT', json: { limit } })
export const loadAutomations = () => api<{ automations: Automation[] }>('/api/automations')
export const changeAutomation = (id: string, op: AutomationOp) => api<{ automations: Automation[] }>(`/api/automations/${encodeURIComponent(id)}`, { method: 'POST', json: { op }, timeoutMs: 70_000 })
export const loadMemory = () => api<MemoryView>('/api/memory')
export const changeMemory = (change: MemoryChange) => api<MemoryView>('/api/memory', { method: 'POST', json: change })
export const loadUsage = (days: number) => api<UsageView>(`/api/usage?days=${days}`)
/** Settings → Usage: how much of each subscription's usage windows is spent (an older backend answers 404). */
export const loadSubscriptionLimits = () => api<SubscriptionsView>('/api/usage/limits', { timeoutMs: 45_000 })

/** Settings → Agents (ADR 0040): the Hermes profiles, one profile's model list (its own model.options), its model. */
export const loadAgentProfiles = () => api<AgentProfilesView>('/api/hermes/profiles')
export const agentModelOptions = (name: string) => api<ModelOptions>(`/api/hermes/profiles/${encodeURIComponent(name)}/models`, { timeoutMs: 70_000 })
export const setAgentModel = (name: string, choice: { model: string | null; provider?: string | null }) =>
  api<AgentModelChange>(`/api/hermes/profiles/${encodeURIComponent(name)}/model`, { method: 'PUT', json: choice })
/** Profile lifecycle and SOUL (ADR 0042): through hermes-admin in the backend, each answer with its undo. */
const profileUrl = (name: string, sub = '') => `/api/hermes/profiles/${encodeURIComponent(name)}${sub}`
export const createAgentProfile = (p: { name: string; description?: string; model?: string | null; provider?: string | null }) =>
  api<ProfileWrite>('/api/hermes/profiles', { method: 'POST', json: p, timeoutMs: 90_000 })
export const renameAgentProfile = (name: string, to: string) => api<ProfileWrite>(profileUrl(name), { method: 'PATCH', json: { name: to }, timeoutMs: 90_000 })
export const describeAgentProfile = (name: string, description: string) => api<ProfileWrite>(profileUrl(name), { method: 'PATCH', json: { description } })
export const deleteAgentProfile = (name: string) => api<ProfileWrite>(profileUrl(name), { method: 'DELETE', timeoutMs: 120_000 })
export const restoreAgentProfile = (name: string, backup: string) => api<ProfileWrite>(profileUrl(name, '/restore'), { method: 'POST', json: { backup }, timeoutMs: 120_000 })
export const agentProfileContents = (name: string) => api<ProfileContents>(profileUrl(name, '/contents'))
export const agentProfileBackups = () => api<{ backups: ProfileBackup[] }>('/api/hermes/profiles/backups')
export const loadAgentSoul = (name: string) => api<ProfileSoul>(profileUrl(name, '/soul'))
export const saveAgentSoul = (name: string, text: string, base: string | null) => api<ProfileWrite>(profileUrl(name, '/soul'), { method: 'PUT', json: { text, base } })
/** Runs the undo a profile write came with (the backend checks each like a fresh write). */
export function undoProfileChange(u: ProfileUndo): Promise<ProfileWrite> {
  switch (u.op) {
    case 'profileDelete': return deleteAgentProfile(u.args[0])
    case 'profileRename': return renameAgentProfile(u.args[0], u.args[1])
    case 'profileDescribe': return describeAgentProfile(u.args[0], u.args[1])
    case 'profileRestore': return restoreAgentProfile(u.args[0], u.args[1])
    case 'setSoul': return saveAgentSoul(u.args[0], u.args[1], u.args[2].base)
  }
}

export type SearchHit = { session: Session & { archived?: boolean }; hit?:{ msgId: number; role: string; ts: number; snippet: string; hits: number } }
export async function searchChats(q: string) {
  const r = await api<{ q: string; title: SearchHit[]; content: SearchHit[] }>(`/api/search?q=${encodeURIComponent(q)}`)
  for (const h of [...r.title, ...r.content]) if (h.session.quick) markQuick(h.session.id)
  return r
}

// Agents per chat (Hermes' own and those of plugin agent sources) and their transcripts, cached like threads
// (screen state, not the store).
type CachedAgents = { agents: AgentInfo[]; sources: AgentSourceInfo[] }
export const cachedAgents = (sessionId: string) => readCache<CachedAgents>(`agents:list ${sessionId}`)?.data ?? null
export const cachedAgentTimeline = (agentId: string) => readCache<AgentItem[]>(`agents:timeline ${agentId}`)?.data ?? null
/** quiet: cached agents are on screen already, the refresh does not show the progress bar. */
export async function loadAgents(sessionId: string, quiet = false): Promise<CachedAgents> {
  const r = await track(api<Partial<CachedAgents>>(`/api/sessions/${encodeURIComponent(sessionId)}/agents`), quiet)
  const out = { agents: r.agents ?? [], sources: r.sources ?? [] }
  writeCache(`agents:list ${sessionId}`, out)
  return out
}
/** quiet: the 3-second poll of a running agent does not light up the progress bar each time. */
export async function loadAgentTimeline(agentId: string, quiet = false) {
  const req = api<{ items: AgentItem[]; agent?: AgentInfo; hasOlder?: boolean }>(agentTimelinePath(agentId))
  const r = await track(req, quiet)
  writeCache(`agents:timeline ${agentId}`, trimMessages(r.items))
  return r
}
/** The agent sources changed (a plugin switched on or off, a connection came or went). */
function setAgentSources(sources: AgentSourceInfo[] | undefined) {
  if (!Array.isArray(sources)) return
  set((st) => ({ inbox: { ...st.inbox, agentSources: sources } }))
  persistInbox()
}

// ---------- inbox ----------
export async function loadInbox(quiet = false) {
  try {
    const r = await track(api<{ open: OpenItem[]; items: InboxItem[]; unread: number; agentSources?: AgentSourceInfo[]; boxes?: InboxBoxes }>('/api/inbox'), quiet)
    for (const x of [...r.open, ...r.items]) if (x.quick) markQuick(x.sessionId)
    set((st) => ({ inbox: reuse(st.inbox, { open: r.open, items: r.items, unread: r.unread, agentSources: r.agentSources ?? [], loaded: true }) }))
    putInbox(r.boxes)
    persistInbox()
    return true
  } catch (err) { handle(err, true); return false }
}
/** Hermes Kanban counts for the Heute view; silent on any failure (older backend, CLI off: stays null). */
export async function loadKanbanStats() {
  try { const { stats } = await api<{ stats: KanbanStats }>('/api/kanban/stats'); set({ kanban: stats }) } catch { /* older backend or CLI off: the row stays hidden */ }
}
/** Active cron jobs for the Heute "routines" row; silent on any failure. */
export async function loadRoutines() {
  try { const { routines } = await api<{ routines: Routine[] }>('/api/kanban/routines'); set({ routines }) } catch { /* older backend: the row stays hidden */ }
}
/** Hermes Kanban's own running/blocked tasks by title for the Heute view; silent on any failure. */
export async function loadKanbanActive() {
  try { const { active } = await api<{ active: KanbanActive }>('/api/kanban/active'); set({ kanbanActive: active }) } catch { /* older backend or CLI off: the row stays hidden */ }
}
export async function markRead(ids: string[] | 'all') {
  if (ids !== 'all' && !ids.length) return
  set((st) => ({ inbox: { ...st.inbox, items: st.inbox.items.map((x) => (ids === 'all' || ids.includes(x.id) ? { ...x, read: true } : x)) } }))
  try {
    const r = await api<{ unread: number }>('/api/inbox/read', { method: 'POST', json: { ids } })
    set((st) => ({ inbox: { ...st.inbox, unread: r.unread } }))
  } catch (err) { handle(err) }
}
/** Clears entries away; the list hears of it as `inbox-dismiss` too. */
export async function dismissInbox(ids: string[]) {
  try {
    const { unread } = await api<{ unread: number }>('/api/inbox/dismiss', { method: 'POST', json: { ids } })
    set((st) => ({ inbox: { ...st.inbox, unread, items: st.inbox.items.filter((x) => !ids.includes(x.id)) } }))
    persistInbox()
  } catch (err) { handle(err) }
}
/** A helper's approval ran out (ADR 0043): its question is asked once more, which leads to a new approval. */
export async function askAgain(itemId: string) {
  try {
    await api(`/api/inbox/${encodeURIComponent(itemId)}/ask-again`, { method: 'POST' })
    toast(t('Wird noch einmal gefragt'))
    loadInbox(true)
    return true
  } catch (err) { handle(err); return false }
}
/** Answers an agent's permission (a plugin's agent source, from the inbox). */
export async function respondAgentPermission(agentId: string, requestId: string, decision: 'allow' | 'deny', message?: string) {
  if (carOffline()) return false
  try {
    await api(`/api/agents/${encodeURIComponent(agentId)}/permissions/${encodeURIComponent(requestId)}`, { method: 'POST', json: { decision, ...(message ? { message } : {}) } })
    toast(decision === 'allow' ? t('Agent-Freigabe erteilt') : t('Agent-Freigabe abgelehnt'), 'success')
    loadInbox(true)
    return true
  } catch (err) { handle(err); loadInbox(true); return false }
}
/** Open requests I may answer: the others wait for somebody else. The card itself, when it is loaded, is newer. */
export const answerable = (st: State, open: OpenItem[]) => open.filter((o) => canAnswer((o.sessionId && sessionOf(st, o.sessionId)) || o))
export const badgeCount = (st = state) => answerable(st, st.inbox.open).length + st.inbox.unread + st.boxesForMe
subscribeBoxes(() => { const n = getBoxes().inbox.open.length; if (n !== state.boxesForMe) set({ boxesForMe: n }) })

const KIND_LABEL: Record<string, string> = {
  approval: 'Freigabe nötig', clarify: 'Rückfrage von Ace', permission: 'Agent braucht eine Freigabe',
  done: 'Fertig', error: 'Fehler', 'agent-done': 'Agent fertig', 'agent-error': 'Agent mit Fehler', 'agent-limit': 'Agent hat ein Limit erreicht',
  automation: 'Automation', snooze: 'Snooze vorbei', signin: 'Neues Gerät',
}
export const kindLabel = (k: string) => t(KIND_LABEL[k] || k)
const SOURCE_LABEL: Record<string, string> = { hermes: 'Ace', agent: 'Agents', cron: 'Cron', webhook: 'Webhook', notify: 'Notify', plugin: 'Plugin', agentbox: 'Agentbox' }
export const sourceLabel = (s: string) => SOURCE_LABEL[s] || s
/** What a notification or toast says about an entry: automations by result and group, chats by kind. */
export function inboxItemLabel(item: InboxItem) {
  // A plugin item's chat (ADR 0046): a notification names the plugin, never the item (a mail's sender or subject).
  if (item.itemChat) return { label: kindLabel(item.kind), title: state.plugins.find((p) => p.id === item.plugin)?.name || item.plugin || 'Ace' }
  if (item.kind !== 'automation') return { label: kindLabel(item.kind), title: isAgentSource(item.source) && item.agentTitle ? item.agentTitle : item.title || 'Ace' }
  if (item.section) return { label: item.title || '', title: item.text }
  const failed = item.status === 'error'
  return { label: `${sourceLabel(item.source)} · ${item.group || item.title || ''}`.replace(/ · $/, ''), title: failed ? `${t('Fehler')}: ${item.title || item.text}` : item.title || item.text }
}

// ---------- live events ----------
// The stream itself (heartbeat watchdog, jittered reconnects) is shared/live-stream.ts inside the
// transport; here: what each event changes, and one catch-up whenever events may have been missed.
let stopStream: (() => void) | null = null
let reloadTimer: ReturnType<typeof setTimeout> | undefined
/** When the stream last delivered anything (hello, ping, an event) and the heartbeat it announced. */
let lastEventAt = 0
let heartbeatMs = DEFAULT_HEARTBEAT_MS

function stopEvents() { stopStream?.(); stopStream = null; set({ live: false }) }

export function connectEvents() {
  stopEvents()
  const b = getBackend()
  if (!b) return
  // A reopened stream catches up; a hello with a new boot id too, unless that stream's open already did.
  const gate = new ResyncGate()
  lastEventAt = Date.now()
  let connection = 0
  stopStream = b.events('/api/events', (name, data) => {
    lastEventAt = Date.now()
    let d: any
    try { d = JSON.parse(data) } catch { return }
    switch (name) {
      case 'hello': {
        const h = d as Hello
        heartbeatMs = h.heartbeatMs || DEFAULT_HEARTBEAT_MS
        if (gate.hello(h.bootId)) resync()
        checkBuild(h.build)
        set({ backend: { version: h.version, install: h.install }, onBox: h.install === 'agentbox', boxes: h.boxes === true, boxesSelf: h.boxesSelf === true })
        writeCache('onBox', state.onBox)
        break
      }
      case 'ping': break
      // Suspended or removed. The page of the box goes to its sign-in, a device says why.
      case 'signed-out':
        stopEvents()
        if (currentTarget()?.kind === 'origin') window.location.assign('/login/')
        else handle(new Unauthorized('unauthorized'))
        break
      case 'session':
        if ((d as Session).system && !state.system && !state.sessions[d.id]) return
        upsert(d)
        break
      case 'removed': remove(d.id); break
      // The board's archive changed (ADR 0028): its count for the filter; the cards come as `session`.
      case 'board-archive': if (typeof d?.count === 'number') setArchiveCount(d.count); break
      // A Chat-tab session changed (ADR 0022): its feed entry, never a board card.
      case 'quick': putQuick(d as QuickChat); break
      // A plugin item's own chat changed (ADR 0046): its card for the item's detail, never on the board.
      case 'item-chat': upsert(d as Session); break
      case 'gateway': {
        const reconnecting = !state.gateway && d.connected
        set({ gateway: d.connected, ...(!d.connected && { transcription: null, speechAvailable: false }) })
        if (reconnecting) checkSpeech()
        if (reconnecting && state.preferHostDictation) checkTranscription()
        break
      }
      // Skills or MCP servers changed (an edit here, an agent, a hand edit): the library tab refetches.
      case 'library': emitLibraryEvent(d); break
      // Settings → Devices (ADR 0048): the list, a pairing code that was redeemed or cancelled, remote access.
      case 'devices': if (Array.isArray(d)) emitDevicesEvent({ name: 'devices', data: d }); break
      case 'pairing': if (typeof d?.id === 'string') emitDevicesEvent({ name: 'pairing', data: d }); break
      case 'remote': if (d && typeof d === 'object') emitDevicesEvent({ name: 'remote', data: d }); break
      // Artifacts were found, changed or went (ADR 0044): open artifact views refetch.
      case 'artifacts': emitArtifactsEvent(d); break
      case 'inbox':
        for (const x of d.open as OpenItem[]) if (x.quick) markQuick(x.sessionId)
        set((st) => ({ inbox: { ...st.inbox, open: d.open, unread: d.unread, agentSources: Array.isArray(d.agentSources) ? d.agentSources : st.inbox.agentSources } })); putInbox(d.boxes); persistInbox(); break
      // A connected box or one of its questions changed (ADR 0055).
      case 'boxes': applyBoxes(d); break
      // An agent source registered, went away or changed its connection (a plugin switched on or off): the inbox
      // filter, the push switch and the agents pane follow; the history refetches (entries of a gone source drop out).
      case 'agents': {
        const before = state.inbox.agentSources.map((x) => x.id).join(',')
        setAgentSources(d?.sources)
        if (state.inbox.agentSources.map((x) => x.id).join(',') !== before) loadInbox(true)
        break
      }
      case 'inbox-item': {
        const item = d as InboxItem
        if (item.quick) markQuick(item.sessionId)
        const known = state.inbox.items.some((x) => x.id === item.id)
        set((st) => ({ inbox: { ...st.inbox, items: known ? st.inbox.items.map((x) => (x.id === item.id ? item : x)) : [item, ...st.inbox.items] } }))
        if (!known) onNewInboxItem(item)
        persistInbox()
        break
      }
      case 'inbox-read': {
        const ids = d.ids as string[] | 'all'
        set((st) => ({ inbox: { ...st.inbox, items: st.inbox.items.map((x) => (ids === 'all' || ids.includes(x.id) ? { ...x, read: true } : x)) } }))
        persistInbox()
        break
      }
      // Entries cleared through POST /api/inbox/dismiss (e.g. the inbox_dismiss tool): gone from the list here too.
      case 'inbox-dismiss': {
        const ids = d.ids as string[]
        set((st) => ({ inbox: { ...st.inbox, items: st.inbox.items.filter((x) => !ids.includes(x.id)) } }))
        persistInbox()
        break
      }
      // Plugins: the catalog changed (switched on/off, status), or a plugin's items: mounted views refetch.
      case 'plugins': loadPlugins(); break
      case 'places': applyPlaces(d as Places); break
      case 'plugin':
        if (typeof d?.plugin !== 'string') return
        bumpPlugin(d.plugin)
        break
      case 'delta':
        set((st) => ({ streaming: { id: d.id, text: (st.streaming && st.streaming.id === d.id ? st.streaming.text : '') + d.text } }))
        break
      case 'message': {
        // Not open: keep a cached copy of that chat current, so opening it shows the new message at once.
        if (d.id !== state.openId) {
          const cached = readCache<ThreadMessage[]>(threadKey(d.id))
          if (cached) persistThread(d.id, [...cached.data, d.message])
          return
        }
        set((st) => ({ messages: [...st.messages, d.message] }))
        persistThread(d.id, state.messages)
        break
      }
      case 'reload':
        // Projects came or went: cards changed their board.
        if (d.board) { loadSessions(false, false, true); return }
        if (d.final && state.streaming?.id === d.id) set({ streaming: null })
        if (d.id !== state.openId) return
        clearTimeout(reloadTimer)
        // Every tool call of a running chat sends one: refresh quietly, the new messages are the feedback.
        reloadTimer = setTimeout(() => refreshThread(d.id, true), 250)
        break
    }
  }, (open) => {
    const attempt = ++connection
    if (open && carMode() && !state.demo) {
      // An open stream alone cannot establish that a cached permission is still valid.
      const current = stopStream
      const valid = () => current === stopStream && attempt === connection && state.auth === 'ok'
      const recheck = async (retries: number) => {
        if (!valid()) return
        const fresh = await resync()
        if (!valid()) return
        if (fresh) set({ live: true })
        else if (retries > 0) setTimeout(() => recheck(retries - 1), 3000)
      }
      recheck(2)
    } else set({ live: open })
    if (open) lastEventAt = Date.now()
    // After a reconnect: catch up on what the stream missed.
    if (open && gate.open() && !carMode()) resync()
  })
}

// Board, inbox, Chat tab, plugins, projects and the open thread from scratch, quietly (the header shows the
// connection state). Coalesced: a trigger during a run queues exactly one more run.
let resyncing: Promise<boolean> | null = null
let resyncAgain = false
export function resync(): Promise<boolean> {
  // A missed `reload final` would leave a finished reply "streaming"; the thread refetch has the full text.
  set({ streaming: null })
  if (resyncing) { resyncAgain = true; return resyncing }
  resyncing = (async () => {
    let fresh = false
    do {
      resyncAgain = false
      const id = state.openId
      for (const p of state.plugins) bumpPlugin(p.id)
      const [board, inbox, thread] = await Promise.all([
        loadSessions(false, false, true), loadInbox(true), id ? refreshThread(id, true) : true,
        loadQuick(true), loadPlugins(), loadPlaces(), loadMe().then(loadPeople), state.showBoardArchived ? loadBoardArchive(true) : null,
      ])
      fresh = board && inbox && (thread || state.openId !== id)
    } while (resyncAgain && state.auth === 'ok')
    return fresh
  })().finally(() => { resyncing = null })
  return resyncing
}

// ---------- a newer UI build ----------
// Plain web served by the backend only (ui-build.web.ts): a hint with a reload button. While the tab is
// hidden it reloads by itself, but only when nothing unsent would be lost (lib/unsent: keyed composer
// text is kept across the reload, attachments, voice notes and recordings are not). Once per build.
function checkBuild(build: string | null) {
  const nb = newerBuild(build, runningBuild, handledBuild())
  if (!nb || !servesThisUi(getBackend())) return
  if (state.newBuild !== nb) set({ newBuild: nb })
  if (AppState.currentState !== 'active') reloadForBuild(false)
}
/** force: the user pressed reload (the hint asks first if something unsent would be lost). */
export function reloadForBuild(force = true) {
  const nb = state.newBuild
  if (!nb || (!force && unsentState() === 'lost')) return
  markBuildHandled(nb)
  reloadPage()
}
export const closeBackendHint = () => set({ backendHintClosed: true })
export function dismissNewBuild() {
  if (state.newBuild) markBuildHandled(state.newBuild)
  set({ newBuild: null })
}

/** In the foreground: an in-app toast; in the background: a local system notification. */
function onNewInboxItem(item: InboxItem) {
  if (item.sessionId && !isForMe(sessionOf(state, item.sessionId) ?? item)) return
  const { label, title } = inboxItemLabel(item)
  // The automation switches (Settings) apply to system notifications; the in-app toast always shows.
  if (appInBackground()) { if (wantsNotification(item)) notifyInboxItem(item, label, title); return }
  if ((item.kind === 'done' || item.kind === 'error') && item.sessionId && item.sessionId === state.openId) return
  const failed = item.kind.endsWith('error') || item.status === 'error'
  toast(label, failed ? 'error' : item.kind === 'done' || item.kind === 'agent-done' || item.kind === 'automation' ? 'success' : 'info', item.sessionId, title, item.kind === 'automation' || item.kind === 'signin' ? item.id : undefined)
}

// Coming back to the foreground: one catch-up, and a new stream if the old one died or went quiet
// while the app slept (a suspended app misses pings without noticing). The new stream's first open does
// not resync again (ResyncGate). Going to the background: a pending new UI build may reload now.
AppState.addEventListener('change', (s) => {
  if (s !== 'active') { if (state.newBuild) reloadForBuild(false); return }
  if (state.auth === 'offline' && !state.demo) { bootstrap(); return }
  if (state.auth !== 'ok') return
  if (!state.live || isQuiet(lastEventAt, heartbeatMs)) connectEvents()
  resync()
})

export { ApiError }

// ---------- the system bot (Ace, ADR 0032) ----------
/**
 * A button of a post of the system bot: one of its actions ('act' + the action's id), undo what it did, no
 * (dropped, similar events muted), later (back in 3 h), restore a withdrawn post; 'yes' = a pre-0.12 proposal.
 */
export async function botPostChoice(id: string, choice: 'undo' | 'yes' | 'no' | 'later' | 'act' | 'restore' | 'up' | 'down' | 'unrate', actionId?: string) {
  try {
    const { item } = await api<{ item: QuickChat | null }>(`/api/system-bot/posts/${encodeURIComponent(id)}/${choice}${actionId ? `/${encodeURIComponent(actionId)}` : ''}`, { method: 'POST' })
    if (item) putQuick(item)
    const suggestion = item?.bot?.suggestion
    if (suggestion) {
      if (choice === 'later') toast(t('Kommt in drei Tagen wieder'))
      else if (choice === 'no') toast(suggestion.kind === 'intro' ? t('Vorschläge ausgeschaltet') : t('Abgelehnt, {name} schlägt das nicht noch einmal vor', { name: item.bot!.name }))
    } else if (item?.bot?.choices?.[0]?.do === 'answer' && (choice === 'act' || choice === 'no')) {
      toast(choice === 'no' ? t('Abgelehnt, {name} schlägt das nicht noch einmal vor', { name: item.bot.name }) : t('Beantwortet'))
    } else if (choice === 'later') toast(t('Kommt in 3 Stunden wieder'))
    // Answered and nothing else open: the backend archived the post, the toast brings it back.
    else if (item?.archivedAt && choice !== 'restore') {
      const text = choice === 'no' ? t('Verworfen; ähnliches meldet er nicht mehr') : t('Erledigt und archiviert')
      toastAction(text, 'success', { label: t('Rückgängig'), run: () => archiveQuick(id, false, { undo: false }) })
    } else if (choice === 'no') toast(t('Verworfen; ähnliches meldet er nicht mehr'))
    return true
  } catch (err) { handle(err); return false }
}
/**
 * A 👍/👎 rating of a post (a swipe or a tap): feedback only, the post stays open. The notice offers undo, which
 * puts back the rating it had before (or none).
 */
export async function rateBotPost(id: string, reaction: 'up' | 'down') {
  const before = state.quick.items[id]?.bot?.reaction || null
  if (before === reaction) return true
  if (!(await botPostChoice(id, reaction))) return false
  toastAction(reaction === 'up' ? t('Als nützlich bewertet') : t('Als nicht nützlich bewertet'), 'success', {
    label: t('Rückgängig'),
    run: () => { void botPostChoice(id, before || 'unrate') },
  })
  return true
}
export const loadBotSettings = () => api<SettingsView>('/api/settings')
export const saveBotSettings = (patch: { models?: Partial<HermesSettings['models']>; systemBot?: Partial<Omit<HermesSettings['systemBot'], 'consult'>> & { consult?: Partial<HermesSettings['systemBot']['consult']> } }) => api<SettingsView>('/api/settings', { method: 'PUT', json: patch })
export const undoBotAction = (id: string) => api<SystemBotStatus>(`/api/system-bot/actions/${encodeURIComponent(id)}/undo`, { method: 'POST' })
export const saveBotRules = (rules: (string | { id: string; text: string })[]) => api<SystemBotStatus>('/api/system-bot/rules', { method: 'PUT', json: { rules } })
export const removeBotRule = (id: string) => api<SystemBotStatus>(`/api/system-bot/rules/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const showPendingBotPost = (id: string) => api<SystemBotStatus>(`/api/system-bot/pending/${encodeURIComponent(id)}`, { method: 'POST' })
export const dropPendingBotPost = (id: string) => api<SystemBotStatus>(`/api/system-bot/pending/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const toggleBotSkill = (name: string, enabled: boolean) => api<SystemBotStatus>(`/api/system-bot/skills/${encodeURIComponent(name)}`, { method: 'PUT', json: { enabled } })
export const removeBotSkill = (name: string) => api<SystemBotStatus>(`/api/system-bot/skills/${encodeURIComponent(name)}`, { method: 'DELETE' })
export const readBotSkill = (name: string) => api<{ name: string; text: string }>(`/api/system-bot/skills/${encodeURIComponent(name)}`)
export const loadBotSources = () => api<BotSourcesView>('/api/system-bot/sources')
export const probeBotSource = (name: string) => api<BotSourcesView>(`/api/system-bot/sources/${encodeURIComponent(name)}/tools`, { method: 'POST' })
export const setBotSource = (name: string, level: 'off' | 'read', tools: string[] = []) => api<BotSourcesView>(`/api/system-bot/sources/${encodeURIComponent(name)}`, { method: 'PUT', json: { level, tools } })
export const setBotSourceOverrides = (name: string, o: BotSourceOverrides) => api<BotSourcesView>(`/api/system-bot/sources/${encodeURIComponent(name)}/overrides`, { method: 'PUT', json: o })
/** Hermes' trust tier of one source, the user's choice; null = "Automatisch" (full). */
export const setBotSourceTrust = (name: string, trust: BotSourceTrust | null) => api<BotSourcesView>(`/api/system-bot/sources/${encodeURIComponent(name)}/trust`, { method: 'PUT', json: { trust } })
export const recommendedBotSources = (apply = false) => api<BotSourcesView>('/api/system-bot/sources-recommended', { method: apply ? 'POST' : 'GET' })
export const dismissBotMigrationNote = () => api<SystemBotStatus>('/api/system-bot/migration-note', { method: 'DELETE' })
export const removeBotMemory = (id: string) => api<SystemBotStatus>(`/api/system-bot/memory/${encodeURIComponent(id)}`, { method: 'DELETE' })
