// The wide layout (desktop app, browser window, large tablet): header with the window's drag region,
// the board as four columns, the chat in a resizable split pane next to it, search as the ⌘K palette
// and "new chat" as a dialog. Keyboard: ⌘K / ⌘N / ⌘1–4 / ⌘5–9 / ↑↓←→ / Enter / Esc / ⌘, (see KEYS below).
// Skills & MCPs (⌘L) and plugin tabs (ADR 0015) sit next to Board and Inbox; a plugin item opens in the same pane as a chat.
// The Chat tab (⌘J, ADR 0022) opens its threads in the same pane; a Chat-tab thread shows only there, a board chat never there.
// The pane opens side by side, as a pop-over or full screen (ADR 0045, lib/detail-mode.ts): only its container's style changes.
import { memo, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Plus, Search, Settings, X } from 'lucide-react-native'
import { COLUMNS } from '@shared/types'
import { BrandTile } from '@/components/BrandTile'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Kbd } from '@/components/ui/kbd'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { TabArea, TabPage } from '@/components/ui/page'
import { DIALOG, DialogHeader, OVERLAY } from '@/components/ui/dialog'
import { Inbox } from '@/components/Inbox'
import { Library, focusLibrarySearch } from '@/components/library/Library'
import { ArtifactsTab, ArtifactsView, focusArtifactsSearch } from '@/components/artifacts/Artifacts'
import { NoAiBanner } from '@/components/NoAiBanner'
import { OfflineBanner, SyncBar } from '@/components/SyncBar'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { SearchPanel } from '@/components/SearchPanel'
import { Composer } from '@/components/Composer'
import { ModelPicker, useModelOptions } from '@/components/ModelPicker'
import { DEFAULT_MODEL, decodeChoice } from '@/lib/models'
import { ThreadPane } from '@/components/thread/ThreadPane'
import { AgentPane } from '@/components/agents/AgentPane'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ChatPlace, useChatPlace } from '@/components/chat/ChatPlace'
import { Ideas } from '@/components/chat/Ideas'
import { QuickChat } from '@/components/chat/QuickChat'
import { BoardBar, BoardColumns, cardMenu } from './BoardColumns'
import { LabelPicker } from '@/components/places/Places'
import { badgeCount, exitDemo, isQuick, sessionOf, setPrefs, toast, useStore, type Tab as TabId } from '@/lib/store'
import { useTabs, type TabDef } from '@/lib/tabs'
import { PluginTab } from '@/components/plugins/PluginTab'
import { PluginDetail } from '@/components/plugins/PluginDetail'
import { groupSessions } from '@/lib/board'
import { useBoardFilter } from '@/lib/places'
import { closePluginItem, closeSettings, closeThread, hasLayer, openAccount, setOverlay, setPane, showNewChat, showSearch, showSettings, showTab, showThread, useNav } from '@/lib/nav'
import { SettingsShell } from '@/components/settings/SettingsShell'
import { isWebDesktop as D, useKeydown, useSplitResize } from '@/lib/web-input'
import { isDesktop, isMac, onShellAction } from '@/lib/desktop'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { shadow } from '@/lib/shadow'
import { tourTarget } from '@/lib/tour'
import { Tour } from '@/components/Tour'
import { takeSharedDraft } from '@/lib/share'
import { useDetailMode } from '@/lib/detail-mode'

// The macOS window has no title bar (Tauri titleBarStyle "Overlay"): the header is the drag region
// and leaves room for the traffic lights.
const TRAFFIC_LIGHTS = isDesktop && isMac ? 88 : 0
const drag = isDesktop ? ({ dataSet: { tauriDragRegion: '' } } as object) : {}
// Enter animations (CSS in PlatformShell.web.tsx).
const anim = (kind: 'overlay' | 'dialog' | 'menu') => ({ dataSet: { hkAnim: kind } }) as object

/** One tab of the header. A component of its own: defined inside Header it was a new type on every render (all tabs remounted). */
const HeaderTab = memo(function HeaderTab({ id, icon, label, plugin, selected, badge, iconOnly }: TabDef & { selected: boolean; badge: number; iconOnly: boolean }) {
  // Plugin tabs always carry their name as tooltip; another tab only while it shows just its icon (Artifacts, narrow).
  const tip = plugin || iconOnly
  return (
    <Pressable ref={tourTarget(`tab-${id}`)} testID={`tab-${id}`} onPress={() => showTab(id)} {...(tip ? ({ dataSet: { tip: label } } as object) : {})} className={cn(D ? 'h-7' : 'h-10', 'flex-row items-center gap-1.5 rounded-md border border-transparent px-2.5 web:transition-colors', selected ? 'bg-background dark:border-input dark:bg-input/30' : 'web:hover:bg-background/50')} style={selected ? shadow('sm') : undefined} accessibilityRole="tab" {...(tip ? { accessibilityLabel: label } : {})} accessibilityState={{ selected: selected }} aria-selected={selected}>
      <Icon as={icon} size={14} tone={selected ? 'foreground' : 'muted-foreground'} />
      {!iconOnly && <Text className={cn('text-dense font-medium', !selected && 'text-muted-foreground')}>{label}</Text>}
      {badge > 0 && <View className="h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1"><Text className="text-[10px] font-semibold tabular-nums text-primary-foreground">{badge > 99 ? '99+' : badge}</Text></View>}
    </Pressable>
  )
})

function Header() {
  const live = useStore((s) => s.live)
  const gateway = useStore((s) => s.gateway)
  const currentTab = useStore((s) => s.tab)
  const demo = useStore((s) => s.demo)
  const badge = useStore((s) => badgeCount(s))
  const tabs = useTabs()
  const settings = useNav((n) => !!n.settings)
  // While Settings are open no tab is selected; a tab goes back to it.
  const tab = settings ? null : currentTab
  // Narrow windows (1024): with two or more plugins their tabs show only the icon (the name is the tooltip and the
  // accessible label), so another plugin does not push "New chat" out of the window.
  const { width } = useWindowDimensions()
  // Artifacts (ADR 0044) shows only its icon below 1180 as well; the search field gives way down to 96 px.
  const narrow = width < 1180
  const pluginsIconOnly = narrow && tabs.filter((x) => x.plugin).length > 1
  // iPad: the status bar sits on top of the window, so the header starts below it (0 on web and desktop).
  const top = useSafeAreaInsets().top
  return (
    // 48 px like the web UI's header; 52 px in the desktop app, where the traffic lights sit in it; 56 px on touch screens.
    <View {...drag} className="flex-row items-center gap-2 border-b border-border bg-background pr-3" style={{ paddingLeft: TRAFFIC_LIGHTS || 16, paddingTop: top, height: (isDesktop ? 52 : D ? 48 : 56) + top }}>
      <View {...drag} className="mr-1 flex-row items-center gap-2">
        <BrandTile size={24} />
        <Text {...drag} className="text-sm font-semibold tracking-tight">Agentbox</Text>
        <View className={cn('h-1.5 w-1.5 rounded-full', live && gateway ? 'bg-success' : live ? 'bg-warning' : 'bg-neutral')} {...({ dataSet: { tip: live && gateway ? t('Live mit Agentbox verbunden') : live ? t('Gateway nicht verbunden (nur Lesen)') : t('Nicht verbunden') } } as object)} accessibilityRole="image" accessibilityLabel={live ? 'live' : 'offline'} />
        {demo && (
          <Pressable accessibilityRole="button" onPress={async () => { await exitDemo(); router.replace('/pair') }} className="flex-row items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5">
            <Text className="text-xs font-medium text-primary">Demo</Text><Icon as={X} size={12} tone="primary" />
          </Pressable>
        )}
      </View>
      <View className="flex-row items-center gap-0.5 rounded-lg bg-muted p-0.5" accessibilityRole="tablist">
        {tabs.map((x) => <HeaderTab key={x.id} {...x} selected={tab === x.id} badge={x.id === 'inbox' ? badge : 0} iconOnly={x.plugin ? pluginsIconOnly : !!x.more && narrow} />)}
      </View>
      <Pressable accessibilityRole="button" onPress={showSearch} className={cn('ml-2 w-64 min-w-24 shrink flex-row items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 web:transition-colors web:hover:bg-muted', D ? 'h-8' : 'h-10')} accessibilityLabel={t('Suche')} {...({ dataSet: { tip: 'off' } } as object)}>
        <Icon as={Search} size={14} tone="muted-foreground" />
        <Text className="flex-1 text-xs text-muted-foreground" numberOfLines={1}>{t('Suchen oder Befehl …')}</Text>
        {D && <Kbd>⌘K</Kbd>}
      </Pressable>
      <View {...drag} className="flex-1 self-stretch" />
      <Button variant="ghost" size="icon-sm" className={cn(settings && 'bg-muted')} onPress={() => (settings ? closeSettings() : showSettings())} accessibilityLabel={t('Einstellungen')} accessibilityState={{ selected: settings }} testID="header-settings" ref={tourTarget('header-settings')} {...({ dataSet: { tip: `${t('Einstellungen')}  ⌘,` } } as object)}><Icon as={Settings} size={16} tone={settings ? 'foreground' : 'muted-foreground'} /></Button>
      <Button size={D ? 'default' : 'sm'} className="ml-1" onPress={showNewChat} accessibilityHint="⌘N" ref={tourTarget('new-chat')}><Icon as={Plus} size={16} tone="primary-foreground" /><Text>{t('Neuer Chat')}</Text></Button>
    </View>
  )
}

function NewChatDialog() {
  const [title, setTitle] = useState('')
  const [draft, setDraft] = useState(false)
  // ?compose=<text> (web) hands its text over like "Share → Agentbox" on the phone (lib/share.ts).
  const [initial, setInitial] = useState(() => { const d = takeSharedDraft(); return d?.text ? { text: d.text } : undefined })
  // The dialog unmounts when it closes: a choice made without sending is gone the next time (default again).
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [text, setText] = useState('')
  const place = useChatPlace()
  const models = useModelOptions()
  return (
    // The web UI's dialog: popover surface, hairline ring, 16 px padding, title 16 px medium.
    <View {...anim('dialog')} className={cn(DIALOG, 'w-[576px] max-w-full')} style={shadow('lg')}>
      <DialogHeader title={t('Neuer Chat')} onClose={() => setOverlay(null)} />
      <View className={cn('gap-3 px-4 pt-3', !D && 'pb-3')}>
        <ChatPlace place={place} wide />
        <Input value={title} onChangeText={setTitle} placeholder={t('Titel (optional)')} className="min-h-9" />
      </View>
      <Composer
        autoFocus
        initial={initial}
        draftKey="new-chat"
        onText={setText}
        placeholder={t('Worum geht es?')}
        onSend={async (msg) => {
          const s = await place.start({ ...msg, title: title.trim() || undefined, draft, ...decodeChoice(model) }).catch((e) => { toast(e instanceof Error ? e.message : String(e), 'error'); return null })
          if (!s) return false
          showThread(s.id)
        }}
      />
      <View className="gap-3 px-4 pb-2 pt-1">
        <Ideas text={text} onPick={(idea) => { setInitial({ text: idea.text }); place.pickIdea(idea.project) }} />
        <LabelPicker project={place.project} value={place.label} onChange={place.pickLabel} />
      </View>
      <View className="flex-row flex-wrap items-center gap-4 px-4 pb-4 pt-1">
        {models && <ModelPicker wide options={models} value={model} onChange={setModel} />}
        <View className="flex-row items-center gap-2">
          <Switch value={draft} onValueChange={setDraft} accessibilityLabel={t('Nur anlegen (New Task, noch nicht starten)')} />
          <Text className="text-xs text-muted-foreground">{t('Nur anlegen (New Task, noch nicht starten)')}</Text>
        </View>
      </View>
    </View>
  )
}

function Overlay() {
  const overlay = useNav((n) => n.overlay)
  if (!overlay) return null
  return (
    // The palette sits high like the web UI's command dialog; the new-chat dialog is centred like its Dialog.
    <KeyboardAvoider className={cn('absolute inset-0 z-40 items-center', overlay === 'search' ? 'pt-[12vh]' : 'justify-center')}>
      <Pressable {...anim('overlay')} className={OVERLAY} onPress={() => setOverlay(null)} accessibilityRole="none" />
      {overlay === 'search' ? (
        <View {...anim('dialog')} className="w-[640px] max-w-[92%]">
          <SearchPanel
            palette
            onClose={() => setOverlay(null)}
            onPick={(id, msgId) => showThread(id, { highlight: msgId })}
            onCommand={(id) => {
              setOverlay(null)
              if (id === 'new-chat') showNewChat()
              else if (id === 'board' || id === 'chat' || id === 'inbox' || id === 'library' || id === 'artifacts' || id.startsWith('plugin:')) showTab(id as TabId)
              else if (id === 'settings') showSettings()
              else if (id === 'projects') showSettings('projects')
              else if (id.startsWith('project:')) { showTab('board'); setPrefs({ project: id.slice(8) }) }
              else if (id.startsWith('account:')) openAccount(id.slice(8))
            }}
          />
        </View>
      ) : <NewChatDialog />}
    </KeyboardAvoider>
  )
}

const SPLIT_KEY = 'hk_split'
const HIDDEN = { display: 'none' } as const

/** The line between board and chat; drag it to resize (mounted with the pane, so the hook sees it). */
function SplitHandle({ onResize, onEnd }: { onResize: (dx: number) => void; onEnd: () => void }) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const pan = useSplitResize(ref, onResize, onEnd)
  return (
    <View ref={ref} {...pan} hitSlop={D ? undefined : 12} className={cn('items-center justify-center bg-transparent web:cursor-col-resize web:hover:bg-primary/20', D ? 'w-[5px]' : 'w-3 web:touch-none')} accessibilityLabel={t('Breite ändern')}>
      <View className="h-full w-px bg-border" />
      {/* Touch: a grip to see and to grab. */}
      {!D && <View className="absolute h-10 w-1 rounded-full bg-muted-foreground/40" />}
    </View>
  )
}

export function DesktopHome() {
  const sessions = useStore((s) => s.sessions)
  const tab = useStore((s) => s.tab)
  const openId = useStore((s) => s.openId)
  const pane = useNav((n) => n.pane)
  const overlay = useNav((n) => n.overlay)
  const settings = useNav((n) => n.settings)
  const { width } = useWindowDimensions()
  const showSnoozed = useStore((s) => s.showSnoozed)
  const archive = useStore((s) => s.boardArchive)
  const showArchived = useStore((s) => s.showBoardArchived)
  const filter = useBoardFilter()
  const { lists, snoozed } = useMemo(() => groupSessions(sessions, showSnoozed, showArchived ? archive.items : null, filter), [sessions, showSnoozed, showArchived, archive.items, filter])
  const [sel, setSel] = useState<{ col: number; idx: number } | null>(null)
  // Plugin tabs mount on their first visit and stay mounted, like the inbox.
  const tabs = useTabs()
  const [seen, setSeen] = useState<TabId[]>([])
  // The Artifacts tab mounts on its first visit (its first query) and stays mounted, like the inbox.
  const [seenArtifacts, setSeenArtifacts] = useState(false)
  useEffect(() => { if (tab === 'artifacts') setSeenArtifacts(true) }, [tab])
  useEffect(() => { if (tab.startsWith('plugin:') && !seen.includes(tab)) setSeen((s) => [...s, tab]) }, [tab])
  const pluginTabIds = tabs.filter((x) => x.plugin).map((x) => x.id)
  // The Chat tab and the other tabs keep their threads apart (ADR 0022): a Chat-tab thread shows in the pane
  // only on the Chat tab, a board chat or plugin item only on the other tabs.
  const onChat = tab === 'chat'
  const pluginPane = pane.kind === 'plugin' && !onChat ? pane : null
  // A plugin item's own chat (ADR 0046) shows only inside its item, never as a pane of its own.
  const itemChatOpen = useStore((s) => !!(s.openId && s.elsewhere[s.openId]?.itemChat))
  const threadId = openId && !itemChatOpen && isQuick(openId) === onChat ? openId : null
  // The agents' full overview and a chat's artifacts, widened, take the whole area under the header (the tabs stay
  // mounted behind them).
  const agentsWide = !pluginPane && !!threadId && pane.kind === 'agents' && !!pane.wide
  const artifactsWide = !pluginPane && !!threadId && pane.kind === 'artifacts' && !!pane.wide
  // How the detail opens (ADR 0045); a widened agents or artifacts view is full screen whatever the mode.
  const mode = useDetailMode()
  const shape = agentsWide || artifactsWide ? 'full' : mode
  const paneOpen = !!(threadId || pluginPane)
  const paneWide = paneOpen && shape === 'full'
  const popover = paneOpen && shape === 'popover'
  const closePane = () => (pluginPane ? closePluginItem() : closeThread())
  const popWidth = Math.min(1040, width - 96)
  const paneTitle = useStore((s) => (threadId && pane.kind === 'artifacts' ? sessionOf(s, threadId)?.title || '' : ''))

  // Split view: thread width in px, remembered; the board keeps at least 520 px.
  const [split, setSplit] = useState(Math.round(width * 0.42))
  useEffect(() => { AsyncStorage.getItem(SPLIT_KEY).then((v) => v && setSplit(Number(v))) }, [])
  const threadWidth = Math.max(380, Math.min(split, width - 520))

  const selected = sel ? lists[COLUMNS[sel.col].id][sel.idx] : undefined
  const move = (col: number, idx: number) => {
    const list = lists[COLUMNS[col].id]
    setSel({ col, idx: Math.max(0, Math.min(idx, list.length - 1)) })
  }
  const act = (id: string) => {
    if (id === 'search') showSearch()
    else if (id === 'new-chat') showNewChat()
    else if (id === 'board' || id === 'chat' || id === 'inbox' || id === 'library' || id === 'artifacts' || id.startsWith('plugin:')) showTab(id as TabId)
    else if (id === 'settings') { if (settings) closeSettings(); else showSettings() }
    else if (id === 'close') { if (overlay) setOverlay(null); else if (settings) closeSettings(); else if (pluginPane) closePluginItem(); else if (threadId) closeThread() }
    else if (id.startsWith('column-')) { showTab('board'); move(Number(id.slice(7)) - 1, 0) }
  }
  useEffect(() => onShellAction(act), [overlay, threadId, lists, pluginPane, settings])

  // KEYS: ⌘K or / search (in the library and artifacts: their own search) · ⌘N or n new chat · ⌘B / ⌘J / ⌘I / ⌘L / ⌘E board / chat / inbox / library / artifacts · ⌘1–4 a column · ⌘5–9 the plugin tabs · ↑ ↓ ← → move
  // in the board · Enter open · Esc close the dialog, then the chat · ⌘, settings.
  useKeydown((e) => {
    if (hasLayer() || e.prevented) return // a lightbox, sheet, menu or dialog is open (or just closed on this key): the keys are its own
    if (e.meta && e.key.toLowerCase() === 'k') { e.preventDefault(); setOverlay(overlay === 'search' ? null : 'search'); return }
    if (e.meta && e.key.toLowerCase() === 'n') { e.preventDefault(); act('new-chat'); return }
    if (e.meta && e.key === ',') { e.preventDefault(); act('settings'); return }
    if (e.meta && (e.key === 'b' || e.key === 'j' || e.key === 'i' || e.key === 'l')) { e.preventDefault(); showTab(e.key === 'b' ? 'board' : e.key === 'j' ? 'chat' : e.key === 'i' ? 'inbox' : 'library'); return }
    if (e.meta && !e.shift && e.key.toLowerCase() === 'e') { e.preventDefault(); showTab('artifacts'); return }
    if (e.meta && /^[1-4]$/.test(e.key)) { e.preventDefault(); act(`column-${e.key}`); return }
    if (e.meta && /^[5-9]$/.test(e.key) && pluginTabIds[Number(e.key) - 5]) { e.preventDefault(); showTab(pluginTabIds[Number(e.key) - 5]); return }
    if (e.key === 'Escape') {
      if (overlay) { e.preventDefault(); setOverlay(null) } else if (settings && !e.typing) { e.preventDefault(); closeSettings() } else if (pluginPane && !e.typing) { e.preventDefault(); closePluginItem() } else if (threadId && !e.typing) { e.preventDefault(); closeThread() } else if (sel && !e.typing) setSel(null)
      return
    }
    if (e.typing || overlay || e.meta || settings) return
    if (e.key === '/') { e.preventDefault(); if (tab === 'library') focusLibrarySearch(); else if (tab === 'artifacts') focusArtifactsSearch(); else showSearch(); return }
    if (e.key === 'n' && tab !== 'chat') { e.preventDefault(); showNewChat(); return }
    if (tab !== 'board') return
    if (!sel && ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'j', 'k'].includes(e.key)) { e.preventDefault(); move(Math.max(0, COLUMNS.findIndex((c) => lists[c.id].length)), 0); return }
    if (!sel) return
    if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); move(sel.col, sel.idx + 1) }
    else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); move(sel.col, sel.idx - 1) }
    else if (e.key === 'ArrowRight' || e.key === 'l') { e.preventDefault(); move(Math.min(3, sel.col + 1), sel.idx) }
    else if (e.key === 'ArrowLeft' || e.key === 'h') { e.preventDefault(); move(Math.max(0, sel.col - 1), sel.idx) }
    else if (e.key === 'Enter' && selected) { e.preventDefault(); showThread(selected.id) }
    else if (e.key === 'ContextMenu' && selected) { e.preventDefault(); cardMenu(selected, { x: width / 2, y: 200 }) }
  })

  return (
    <View className="flex-1 bg-background">
      <Header />
      <SyncBar />
      <OfflineBanner />
      <NoAiBanner />
      {/* Settings take the area under the header; board, inbox and the open chat stay mounted behind them. */}
      {settings && <SettingsShell nav={settings} />}
      <View className="flex-1 flex-row" style={settings ? HIDDEN : undefined}>
        <View className="min-w-0 flex-1 flex-row" style={paneWide ? HIDDEN : undefined}><TabArea>
          {/* The inbox stays mounted after its first visit: switching back is instant and keeps its scroll position.
              Every tab lays itself out for the width the tab area has (the chat pane takes some). */}
          <TabPage id="board" hidden={tab !== 'board'}><BoardBar snoozed={snoozed} archived={archive.count} /><BoardColumns lists={lists} visible={4} selection={sel} openId={openId} /></TabPage>
          <TabPage id="chat" hidden={tab !== 'chat'}><QuickChat /></TabPage>
          <TabPage id="inbox" hidden={tab !== 'inbox'}><Inbox /></TabPage>
          <TabPage id="library" hidden={tab !== 'library'}><Library /></TabPage>
          {(tab === 'artifacts' || seenArtifacts) && <TabPage id="artifacts" hidden={tab !== 'artifacts'}><ArtifactsTab /></TabPage>}
          {seen.map((id) => <TabPage key={id} id={id} hidden={tab !== id}><PluginTab tabId={id} layout="desktop" /></TabPage>)}
        </TabArea></View>
        {paneOpen && (
          <>
            {/* Every mode renders the same children in the same places (false where one is not used): switching
                restyles the pane's container and never remounts the detail (scroll, typed text, a running stream stay). */}
            {popover && <Pressable {...anim('overlay')} className={cn(OVERLAY, 'z-30')} onPress={closePane} accessibilityRole="none" testID="detail-backdrop" />}
            {shape === 'side' && <SplitHandle onResize={(dx) => setSplit((w) => Math.max(380, Math.min(w, width - 520)) - dx)} onEnd={() => setSplit((w) => { AsyncStorage.setItem(SPLIT_KEY, String(Math.round(w))); return w })} />}
            <View
              style={paneWide ? { flex: 1 } : popover ? [{ position: 'absolute', top: 24, bottom: 24, left: (width - popWidth) / 2, width: popWidth }, shadow('lg')] : { width: threadWidth }}
              className={cn('min-w-0', popover && cn(DIALOG, 'z-30 bg-background'))}
              testID="detail-pane" {...({ dataSet: { detailMode: shape } } as object)}
            >
              {/* A render error in the pane stays in the pane: the board stays usable (it used to take the whole window down). */}
              <ErrorBoundary resetKey={pluginPane ? `plugin:${pluginPane.plugin}:${pluginPane.item}` : `${pane.kind}:${threadId}:${pane.kind === 'agents' ? pane.agent ?? '' : ''}`} onClose={closePane}>
                {pluginPane
                  ? <PluginDetail key={`${pluginPane.plugin}:${pluginPane.item}`} plugin={pluginPane.plugin} item={pluginPane.item} embedded />
                  : pane.kind === 'agents' && threadId
                  ? <AgentPane key={`${threadId}:${pane.agent ?? ''}`} id={threadId} agent={pane.agent} embedded wide={agentsWide} onWide={(wide) => setPane({ kind: 'agents', agent: pane.agent, wide })} onBack={() => setPane({ kind: 'thread' })} />
                  : pane.kind === 'artifacts' && threadId
                  ? <ArtifactsView key={`artifacts:${threadId}`} session={threadId} title={paneTitle} embedded wide={artifactsWide} onWide={(wide) => setPane({ kind: 'artifacts', wide })} onBack={() => setPane({ kind: 'thread' })} onAll={() => { setPane({ kind: 'thread' }); showTab('artifacts') }} />
                  : threadId ? <ThreadPane key={threadId} sessionId={threadId} embedded /> : null}
              </ErrorBoundary>
            </View>
          </>
        )}
      </View>
      <Overlay />
      <Tour />
    </View>
  )
}
