// Where things open, by layout. On a phone (and a narrow window) a thread, a chat's agents and their transcripts, search
// and "new chat" are screens on the navigation stack. In the wide layout (desktop, large tablet) the
// thread and the transcript open in the split pane next to the board, search and "new chat" as
// overlays, so the board stays in view.
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import { Dimensions, Platform } from 'react-native'
import { router } from 'expo-router'
import { focusInboxItem, getState, isItemChat, isQuick, itemChatTarget, markRead, openThread, setPrefs, setTab, subscribe, type Tab as TabId, switchAccount } from './store'
import { accountOf } from './accounts'
import { confirm } from './confirm'
import { t } from './i18n'
import { unsentState } from './unsent'
import { parseTarget, type NotifyTarget } from './notify-target'
import { showBox } from './box-questions'

export type Layout = 'phone' | 'tablet' | 'desktop'
/** Breakpoints (window width in dp/px): tablet = two columns side by side, desktop = four + split. */
export const layoutFor = (width: number): Layout => (width >= 1024 ? 'desktop' : width >= 700 ? 'tablet' : 'phone')

export type Pane = { kind: 'thread' } | { kind: 'agents'; agent?: string; wide?: boolean } | { kind: 'artifacts'; wide?: boolean } | { kind: 'plugin'; plugin: string; item: string } | { kind: 'question'; id: string }
/** Settings' sections; components/settings/sections.tsx groups them. Agentbox Cloud links to them by id. */
export const SETTINGS_SECTIONS = [
  'overview', 'bot', 'memory', 'automations', 'agents', 'usage', 'ai', 'code', 'apps', 'skills', 'browser',
  'members', 'roles', 'activity', 'boxes', 'signin', 'profile',
  'general', 'accounts', 'board', 'projects', 'notifications', 'devices', 'connection', 'plugins', 'data', 'health', 'about',
] as const
export type BuiltinSettingsSection = (typeof SETTINGS_SECTIONS)[number]
/** A section a running plugin adds (ADR 0041): `ext:<plugin>:<section>`. */
export type PluginSettingsSection = `ext:${string}`
export type SettingsSection = BuiltinSettingsSection | PluginSettingsSection
const EXT_SECTION = /^ext:[a-z0-9][\w-]*:[a-z][\w-]*$/
export const isPluginSection = (s: unknown): s is PluginSettingsSection => typeof s === 'string' && EXT_SECTION.test(s)
export const isSettingsSection = (s: unknown): s is SettingsSection => SETTINGS_SECTIONS.includes(s as BuiltinSettingsSection) || isPluginSection(s)
/** The section an address names. `cloud` was a section of its own before its links moved to the overview. */
export const sectionFromUrl = (s: unknown) => (s === 'cloud' ? 'overview' : isSettingsSection(s) ? s : undefined)
/** `ext:<plugin>:<section>` → its parts. */
export const pluginSectionOf = (s: PluginSettingsSection) => { const [, plugin, section] = s.split(':'); return { plugin, section } }
/** Settings open in the wide layout: a section, one plugin's settings inside Plugins, or one item of a section (a person, a role, a connected box). */
export type SettingsNav = { section: SettingsSection; plugin?: string; item?: string }
const within = (section: SettingsSection, id?: string): SettingsNav => ({ section, ...(id ? { [section === 'plugins' ? 'plugin' : 'item']: id } : {}) })
type Nav = { pane: Pane; overlay: 'search' | 'new' | null; settings: SettingsNav | null }

let nav: Nav = { pane: { kind: 'thread' }, overlay: null, settings: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<Nav>) => { nav = { ...nav, ...patch }; listeners.forEach((l) => l()) }
export const getNav = () => nav
export function useNav<T>(select: (n: Nav) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => select(nav))
}

/** Wide layout right now (read at call time, so it also holds before the home screen rendered). */
export const isWide = () => layoutFor(Dimensions.get('window').width) === 'desktop'

// On the web the address of the home screen names what is open in Settings (/#settings/<section>), so a reload stays
// there and the browser's back works (lib/settings-address.ts).
export const settingsHash = (s: SettingsNav | null) => {
  const id = s?.plugin ?? s?.item
  return s ? `settings/${s.section}${id ? `/${encodeURIComponent(id)}` : ''}` : ''
}
export function parseSettingsHash(hash: unknown): SettingsNav | null {
  const [area, section, id] = String(hash ?? '').split('/')
  if (area !== 'settings' || !isSettingsSection(section)) return null
  return within(section, id && decodeURIComponent(id))
}
export const setSettingsNav = (settings: SettingsNav | null) => set({ settings })

// Pages that stand above the home screen in the wide layout (components/PageHeader).
let pages = 0
export function usePageAboveHome() {
  useEffect(() => { pages++; return () => { pages-- } }, [])
}
/** Wide layout: back to the home screen, from wherever, also when a page was opened by its address. */
export function toHome() {
  const hash = Platform.OS === 'web' ? settingsHash(nav.settings) : ''
  const home = hash ? (`/#${hash}` as const) : '/'
  if (router.canGoBack()) router.dismissTo(home)
  else if (pages) router.replace(home)
}

export const setPane = (pane: Pane) => set({ pane })
export const setOverlay = (overlay: Nav['overlay']) => set({ overlay })

// Layers above the screen (lightbox, bottom sheet, popover menu) take Esc first: the desktop
// keyboard handler leaves Esc alone while one is open.
let layers = 0
export const hasLayer = () => layers > 0
export function useLayer(open: boolean) {
  // Before it is painted: an Esc right after a dialog appeared closed the settings behind it instead.
  useLayoutEffect(() => {
    if (!open) return
    layers++
    return () => { layers-- }
  }, [open])
}

const threadHref = (id: string) => `/thread/${encodeURIComponent(id)}` as const

/**
 * Opens a chat: in the split pane (wide) or as a screen (phone). `replace` swaps the current screen.
 * A Chat-tab session (ADR 0022) opens in the Chat tab, whoever asks (inbox, toast, search, a push).
 * `highlight`: a search hit's message id, scrolled into view and marked.
 */
export function showThread(id: string, opts: { replace?: boolean; highlight?: number } = {}) {
  // A plugin item's own chat (ADR 0046) lives in the item's detail: an inbox entry, a toast or a push opens the item.
  const ic = itemChatTarget(id)
  if (ic) { showTab(`plugin:${ic.plugin}`); showPluginItem(ic.plugin, ic.item); return }
  if (isQuick(id)) showBox(null)
  if (isQuick(id) && getState().tab !== 'chat') showTab('chat')
  openThread(id, { highlight: opts.highlight })
  if (isWide()) {
    set({ pane: { kind: 'thread' }, overlay: null, settings: null })
    toHome()
    return
  }
  if (opts.replace) router.replace(threadHref(id))
  else router.push(threadHref(id))
}

/** The agents of a chat (and optionally one agent's transcript). */
export function showAgents(sessionId: string, agent?: string) {
  if (isWide()) { openThread(sessionId); set({ pane: { kind: 'agents', agent }, settings: null }); return }
  router.push({ pathname: '/agents/[id]', params: agent ? { id: sessionId, agent } : { id: sessionId } })
}

/** The artifacts of a chat (ADR 0044): the pane next to the board (wide), a screen (phone). */
export function showArtifacts(sessionId: string) {
  if (isWide()) { openThread(sessionId); set({ pane: { kind: 'artifacts' }, settings: null }); return }
  router.push({ pathname: '/artifacts/[id]', params: { id: sessionId } })
}

/**
 * The message an artifact came from: its chat, scrolled to the message and marked. A Chat-tab chat opens in the
 * Chat tab, a board chat in the board's thread (from the Chat tab: on the board).
 */
export function showArtifactSource(sessionId: string, msgId: number) {
  if (!isQuick(sessionId) && getState().tab === 'chat') showTab('board')
  showThread(sessionId, { highlight: msgId })
}

/**
 * Settings: in the wide layout an area of the home screen under the same header as Board and Inbox
 * (components/desktop/DesktopHome.tsx), on a phone screens on the stack (/settings, /settings?section=…,
 * /settings/plugins/<id>). `id`: a plugin, or the person or role of the section. Without a section the phone shows the list of sections, which is its overview, the desktop the overview.
 */
export function showSettings(section?: SettingsSection, id?: string) {
  if (isWide()) {
    set({ settings: within(section || 'overview', id), overlay: null })
    toHome()
    return
  }
  if (section === 'plugins' && id) router.push({ pathname: '/settings/plugins/[id]', params: { id } })
  else router.push(section && section !== 'overview' ? { pathname: '/settings', params: { section, ...(id ? { item: id } : {}) } } : '/settings')
}
/** A tab of the home screen (Board, Inbox, …); closes Settings in the wide layout. */
export function showTab(tab: Parameters<typeof setTab>[0]) {
  if (nav.settings) set({ settings: null })
  setTab(tab)
}
export const showPluginSettings = (id: string) => showSettings('plugins', id)

/** Back in Settings: one plugin, person or role → its section, a section → the board (wide) / the previous screen (phone). */
export function closeSettings() {
  if (isWide()) {
    const s = nav.settings
    set({ settings: s?.plugin || s?.item ? { section: s.section } : null })
    return
  }
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/** Closes Settings, the pane and any overlay: what is open belongs to the account that is left (ADR 0049). */
export const resetNav = () => set({ pane: { kind: 'thread' }, overlay: null, settings: null })

/** Asks first when leaving the open account would lose attachments that are not sent yet. */
export const mayLeaveAccount = async () => unsentState() !== 'lost'
  || confirm(t('Account wechseln?'), t('Anhänge, Sprachnachrichten und Aufnahmen, die noch nicht gesendet sind, gehen dabei verloren.'), t('Wechseln'))

/** Opens another account at its board. */
export async function openAccount(id: string) {
  if (!(await mayLeaveAccount())) return
  resetNav()
  if (router.canGoBack()) router.dismissTo('/')
  else router.replace('/')
  await switchAccount(id)
}

export function runSearchCommand(id: string) {
  if (id === 'new-chat') showNewChat()
  else if (id === 'board' || id === 'chat' || id === 'inbox' || id === 'library' || id === 'artifacts' || id.startsWith('plugin:')) showTab(id as TabId)
  else if (id === 'settings') showSettings()
  else if (id === 'projects') showSettings('projects')
  else if (id.startsWith('project:')) { showTab('board'); setPrefs({ project: id.slice(8) }) }
  else if (id.startsWith('account:')) openAccount(id.slice(8))
}

export function showSearch() {
  if (isWide()) set({ overlay: 'search' })
  else router.push('/search')
}

export function showNewChat() {
  if (isWide()) set({ overlay: 'new' })
  else router.push('/new')
}

/** Back from a thread / transcript: closes the pane (wide) or pops the screen. */
export function closeThread() {
  if (isWide()) { openThread(null); set({ pane: { kind: 'thread' } }); return }
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/** A plugin item's detail: in the split pane (wide) or as a screen (phone). */
export function showPluginItem(plugin: string, item: string) {
  if (isWide()) {
    set({ pane: { kind: 'plugin', plugin, item }, overlay: null, settings: null })
    toHome()
    return
  }
  router.push({ pathname: '/plugin/[id]/[item]', params: { id: plugin, item } })
}

/** Closes a plugin item: the pane goes back to the chat (if one is open), the phone screen pops. */
export function closePluginItem() {
  if (isWide()) {
    // The item's own chat was the open thread: it does not stay in the pane on its own.
    if (isItemChat(getState().openId)) openThread(null)
    set({ pane: { kind: 'thread' } })
    return
  }
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/** The Chat tab with the chat of a connected box, or with Ace's (null). */
export function showBoxChat(box: string | null) {
  // What is open beside it belongs to the other chat.
  if (nav.pane.kind === 'question') set({ pane: { kind: 'thread' } })
  if (box && isQuick(getState().openId)) openThread(null)
  showBox(box)
  if (getState().tab !== 'chat') showTab('chat')
}
/** A question of a connected box, in the box's chat: in the split pane (wide) or as a screen (phone). */
export function showQuestion(box: string, id: string) {
  showBoxChat(box)
  if (isWide()) {
    set({ pane: { kind: 'question', id }, overlay: null, settings: null })
    toHome()
    return
  }
  router.push({ pathname: '/question/[id]', params: { id } })
}
export function closeQuestion() {
  if (isWide()) { set({ pane: { kind: 'thread' } }); return }
  if (router.canGoBack()) router.back()
  else router.replace('/')
}
/** The card a question came from. A board card does not show on the Chat tab. */
export function showCardOf(id: string) {
  if (!isQuick(id) && getState().tab === 'chat') showTab('board')
  showThread(id)
}

/** The inbox at one entry (expanded, scrolled to, marked read), or the settings it is about; on a phone the screens above the home screen close. */
export function showInboxItem(id: string) {
  const section = getState().inbox.items.find((x) => x.id === id)?.section
  if (isSettingsSection(section)) { markRead([id]); showSettings(section); return }
  if (nav.settings) set({ settings: null })
  focusInboxItem(id)
  if (!isWide() && router.canGoBack()) router.dismissTo('/')
}

/**
 * A tap on a notification: a hash route (lib/notify-target.ts) or, from older notifications and the
 * desktop shell, a bare session id. Returns false when there was nothing to open.
 */
export function openTarget(target: NotifyTarget | string | null | undefined) {
  const to = typeof target !== 'string' ? target
    : target.includes('#') ? parseTarget(target)
      : target ? { tab: 'board' as const, sessionId: target, itemId: null } : null
  if (!to) return false
  // A notification of another account: that one opens first.
  const account = typeof target === 'string' ? accountOf(target) : null
  if (account && !getState().account) {
    // The app just started with this tap: once its last account is known.
    const stop = subscribe(() => { if (getState().account) { stop(); openTarget(target) } })
    return true
  }
  if (account && account !== getState().account && getState().accounts.some((a) => a.id === account)) {
    void openAccount(account).then(() => openTarget(to))
    return true
  }
  if (to.itemId) { showInboxItem(to.itemId); return true }
  if (to.box) {
    if (to.box.question) showQuestion(to.box.id, to.box.question)
    else showBoxChat(to.box.id)
    return true
  }
  if (to.tab.startsWith('plugin:')) {
    showTab(to.tab)
    const plugin = to.tab.slice(7).split('.')[0]
    if (to.pluginItem) showPluginItem(plugin, to.pluginItem)
    return true
  }
  if (to.tab === 'inbox') showTab('inbox')
  if (to.tab === 'chat') showTab('chat')
  if (to.sessionId) showThread(to.sessionId)
  else if (to.tab === 'board') showTab('board')
  return true
}
