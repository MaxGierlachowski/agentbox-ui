// The wide layout (desktop app, browser window, large tablet): header with the window's drag region,
// the board as four columns, the chat in a resizable split pane next to it, search as the ⌘K palette
// and "new chat" as a dialog. Keyboard: ⌘K / ⌘N / ⌘1–4 / ⌘5–9 / ↑↓←→ / Enter / Esc / ⌘, (see KEYS below).
// Skills & MCPs (⌘L) and plugin tabs (ADR 0015) sit next to Board and Inbox; a plugin item opens in the same pane as a chat.
// The Chat tab (⌘J, ADR 0022) opens its threads in the same pane; a Chat-tab thread shows only there, a board chat never there.
// The pane opens side by side, as a pop-over or full screen (ADR 0045, lib/detail-mode.ts): only its container's style changes.
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Settings } from 'lucide-react-native'
import { COLUMNS } from '@shared/types'
import { Text } from '@/components/ui/text'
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
import { WorkspacePicker } from '@/components/WorkspacePicker'
import { ModelPicker, useModelOptions } from '@/components/ModelPicker'
import { DEFAULT_MODEL, decodeChoice } from '@/lib/models'
import { ThreadPane } from '@/components/thread/ThreadPane'
import { AgentPane } from '@/components/agents/AgentPane'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ChatPlace, useChatPlace } from '@/components/chat/ChatPlace'
import { Ideas } from '@/components/chat/Ideas'
import { BoxThread } from '@/components/boxes/BoxThread'
import { QuickChat } from '@/components/chat/QuickChat'
import { useCarMode } from '@/lib/car-mode'
import { NewChatLayout } from '../chat/CarNewChat'
import { AppHeader } from './AppHeader'
import { BoardBar, BoardColumns, cardMenu } from './BoardColumns'
import { LabelPicker } from '@/components/places/Places'
import { isQuick, sessionOf, setPrefs, toast, useStore, type Tab as TabId } from '@/lib/store'
import { useTabs, useMayOpenTab } from '@/lib/tabs'
import { can, useCan } from '@/lib/me'
import { NotAllowed } from '@/components/people/Watching'
import { PluginTab } from '@/components/plugins/PluginTab'
import { PluginDetail } from '@/components/plugins/PluginDetail'
import { groupSessions } from '@/lib/board'
import { useBoardFilter } from '@/lib/places'
import { closePluginItem, closeQuestion, closeSettings, closeThread, hasLayer, runSearchCommand, setOverlay, setPane, showNewChat, showSearch, showSettings, showTab, showThread, useNav } from '@/lib/nav'
import { useSettingsAddress } from '@/lib/settings-address'
import { SettingsShell } from '@/components/settings/SettingsShell'
import { isWebDesktop as D, useKeydown, useSplitResize } from '@/lib/web-input'
import { onShellAction } from '@/lib/desktop'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { shadow } from '@/lib/shadow'
import { Tour } from '@/components/Tour'
import { takeSharedDraft } from '@/lib/share'
import { useDetailMode } from '@/lib/detail-mode'

// Enter animations (CSS in PlatformShell.web.tsx).
const anim = (kind: 'overlay' | 'dialog' | 'menu') => ({ dataSet: { hkAnim: kind } }) as object

function NewChatDialog() {
  const [draft, setDraft] = useState(false)
  // ?compose=<text> (web) hands its text over like "Share → Agentbox" on the phone (lib/share.ts).
  const [initial, setInitial] = useState(() => { const d = takeSharedDraft(); return d?.text ? { text: d.text } : undefined })
  // The dialog unmounts when it closes: a choice made without sending is gone the next time (default again).
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [text, setText] = useState('')
  const place = useChatPlace()
  const models = useModelOptions()
  if (!useCan('cards.create')) {
    return (
      <View {...anim('dialog')} className={cn(DIALOG, 'w-[576px] max-w-full')} style={shadow('lg')}>
        <DialogHeader title={t('Neuer Chat')} onClose={() => setOverlay(null)} />
        <View className="h-56"><NotAllowed who={t('wer Karten anlegen darf')} /></View>
      </View>
    )
  }
  return (
    // The web UI's dialog: popover surface, hairline ring, 16 px padding, title 16 px medium.
    <View {...anim('dialog')} className={cn(DIALOG, 'w-[576px] max-w-full')} style={shadow('lg')}>
      <DialogHeader title={t('Neuer Chat')} onClose={() => setOverlay(null)} />
      <View className={cn('gap-2 px-4 pt-3', !D && 'pb-3')}>
        <ChatPlace place={place} wide />
        <WorkspacePicker wide project={place.project} edited={!!text || !!initial || !!place.label || !!place.bot || model !== DEFAULT_MODEL} />
      </View>
      <Composer
        autoFocus
        initial={initial}
        draftKey={place.draftKey}
        onText={setText}
        placeholder={t('Worum geht es?')}
        onSend={async (msg) => {
          const s = await place.start({ ...msg, draft, ...decodeChoice(model) }).catch((e) => { toast(e instanceof Error ? e.message : String(e), 'error'); return null })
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
              runSearchCommand(id)
            }}
          />
        </View>
      ) : <NewChatLayout close={() => setOverlay(null)}><NewChatDialog /></NewChatLayout>}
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
    <View ref={ref} {...pan} hitSlop={D ? undefined : 12} className={cn('items-center justify-center bg-transparent web:cursor-col-resize web:hover:bg-primary/20', D ? 'w-[5px]' : 'w-3 web:touch-none')} role="separator" accessibilityLabel={t('Breite ändern')}>
      <View className="h-full w-px bg-border" />
      {/* Touch: a grip to see and to grab. */}
      {!D && <View className="absolute h-10 w-1 rounded-full bg-muted-foreground/40" />}
    </View>
  )
}

export function DesktopHome({ carBoard }: { carBoard?: (selection?: string) => React.ReactNode }) {
  const car = useCarMode()
  useSettingsAddress()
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
  const currentColumn = useStore((state) => state.column)
  const [sel, setSel] = useState<{ col: number; idx: number } | null>(null)
  // Plugin tabs mount on their first visit and stay mounted, like the inbox.
  const tabs = useTabs()
  useMayOpenTab()
  const [seen, setSeen] = useState<TabId[]>([])
  // The Artifacts tab mounts on its first visit (its first query) and stays mounted, like the inbox.
  const [seenArtifacts, setSeenArtifacts] = useState(false)
  useEffect(() => { if (tab === 'artifacts') setSeenArtifacts(true) }, [tab])
  useEffect(() => { if (tab.startsWith('plugin:') && !seen.includes(tab)) setSeen((s) => [...s, tab]) }, [tab])
  const pluginTabIds = tabs.filter((x) => x.plugin).map((x) => x.id)
  // The Chat tab and the other tabs keep their threads apart (ADR 0022): a Chat-tab thread shows in the pane
  // only on the Chat tab, a board chat or plugin item only on the other tabs.
  const onChat = tab === 'chat'
  const questionId = pane.kind === 'question' && onChat ? pane.id : null
  const pluginPane = pane.kind === 'plugin' && !onChat ? pane : null
  // A plugin item's own chat (ADR 0046) shows only inside its item, never as a pane of its own.
  const itemChatOpen = useStore((s) => !!(s.openId && s.elsewhere[s.openId]?.itemChat))
  const threadId = !questionId && openId && !itemChatOpen && isQuick(openId) === onChat ? openId : null
  // The agents' full overview and a chat's artifacts, widened, take the whole area under the header (the tabs stay
  // mounted behind them).
  const agentsWide = !pluginPane && !!threadId && pane.kind === 'agents' && !!pane.wide
  const artifactsWide = !pluginPane && !!threadId && pane.kind === 'artifacts' && !!pane.wide
  // How the detail opens (ADR 0045); a widened agents or artifacts view is full screen whatever the mode.
  const mode = useDetailMode()
  const shape = (car && width < 1200) || agentsWide || artifactsWide ? 'full' : mode
  const paneOpen = !!(threadId || pluginPane || questionId)
  const paneWide = paneOpen && shape === 'full'
  const popover = paneOpen && shape === 'popover'
  const closePane = () => (pluginPane ? closePluginItem() : questionId ? closeQuestion() : closeThread())
  const popWidth = Math.min(1040, width - 96)
  const paneTitle = useStore((s) => (threadId && pane.kind === 'artifacts' ? sessionOf(s, threadId)?.title || '' : ''))

  // Split view: thread width in px, remembered; the board keeps at least 520 px.
  const [split, setSplit] = useState(Math.round(width * 0.42))
  useEffect(() => { AsyncStorage.getItem(SPLIT_KEY).then((v) => v && setSplit(Number(v))) }, [])
  const threadWidth = Math.max(car ? 560 : 380, Math.min(split, width - 520))

  const selected = sel ? lists[COLUMNS[sel.col].id][sel.idx] : undefined
  const move = (col: number, idx: number) => {
    if (car && currentColumn !== COLUMNS[col].id) setPrefs({ column: COLUMNS[col].id })
    const list = lists[COLUMNS[col].id]
    setSel({ col, idx: Math.max(0, Math.min(idx, list.length - 1)) })
  }
  const act = (id: string) => {
    if (id === 'search') showSearch()
    else if (id === 'new-chat') showNewChat()
    else if (id === 'board' || id === 'chat' || id === 'inbox' || id === 'library' || id === 'artifacts' || id.startsWith('plugin:')) showTab(id as TabId)
    else if (id === 'settings') { if (settings) closeSettings(); else showSettings() }
    else if (id === 'close') { if (overlay) setOverlay(null); else if (settings) closeSettings(); else if (paneOpen) closePane() }
    else if (id.startsWith('column-')) { showTab('board'); move(Number(id.slice(7)) - 1, 0) }
  }
  useEffect(() => onShellAction(act), [overlay, threadId, lists, pluginPane, questionId, settings])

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
      if (overlay) { e.preventDefault(); setOverlay(null) } else if (settings && !e.typing) { e.preventDefault(); closeSettings() } else if (paneOpen && !e.typing) { e.preventDefault(); closePane() } else if (sel && !e.typing) setSel(null)
      return
    }
    if (e.typing || overlay || e.meta || settings) return
    if (e.key === '/') { e.preventDefault(); if (tab === 'library') focusLibrarySearch(); else if (tab === 'artifacts') focusArtifactsSearch(); else showSearch(); return }
    if (e.key === 'n' && tab !== 'chat' && can('cards.create')) { e.preventDefault(); showNewChat(); return }
    if (tab !== 'board') return
    if (!sel && ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'j', 'k'].includes(e.key)) { e.preventDefault(); move(Math.max(0, COLUMNS.findIndex((column) => car ? currentColumn === column.id : lists[column.id].length)), 0); return }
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
      <AppHeader />
      <SyncBar />
      <OfflineBanner />
      <NoAiBanner />
      {/* Settings take the area under the header; board, inbox and the open chat stay mounted behind them. */}
      {settings && <SettingsShell nav={settings} />}
      <View className="flex-1 flex-row" style={settings ? HIDDEN : undefined}>
        <View className="min-w-0 flex-1 flex-row" style={paneWide ? HIDDEN : undefined}><TabArea>
          {/* The inbox stays mounted after its first visit: switching back is instant and keeps its scroll position.
              Every tab lays itself out for the width the tab area has (the chat pane takes some). */}
          <TabPage id="board" hidden={tab !== 'board'}>{carBoard?.(selected?.id) ?? <><BoardBar snoozed={snoozed} archived={archive.count} /><BoardColumns lists={lists} visible={4} selection={sel} openId={openId} /></>}</TabPage>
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
              <ErrorBoundary resetKey={questionId ? `question:${questionId}` : pluginPane ? `plugin:${pluginPane.plugin}:${pluginPane.item}` : `${pane.kind}:${threadId}:${pane.kind === 'agents' ? pane.agent ?? '' : ''}`} onClose={closePane}>
                {questionId
                  ? <BoxThread key={questionId} id={questionId} embedded />
                  : pluginPane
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
