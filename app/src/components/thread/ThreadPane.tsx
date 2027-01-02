// One chat: header, messages, open approvals / questions and the composer. A screen on the phone
// (app/thread/[id].tsx), the right half of the split view on the desktop (embedded). A Chat-tab chat
// (ADR 0022) is the same pane as a thread: header "Thread", the message on top, a line with the number
// of replies under it, no board column.
import { useCarMode } from '@/lib/car-mode'
import { useCarOffline } from '@/lib/store'
import { stopReading } from '@/lib/read-aloud'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { useNavigation } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ellipsis, AlarmClock, Archive, ArchiveRestore, ArrowLeft, Check, Columns3, MessagesSquare, Undo2, X } from 'lucide-react-native'
import { AgentsButton } from '@/components/agents/AgentTree'
import { COLUMNS, type CardHistory, type Column, type FileInfo, type OutgoingMessage, type AgentChip, type QuickChat, type ThreadMessage } from '@shared/types'
import { stripMediaTags } from '@shared/media-tags'
import { stripUpdates } from '@shared/item-chat'
import { threadSummary } from '@shared/quick-chat'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { MessageView } from '@/components/MessageView'
import { ToolGroup } from './ToolGroup'
import { toolRuns } from '@/lib/tool-group'
import { Markdown } from '@/components/Markdown'
import { PendingPrompt, useRequests } from '@/components/PendingPrompt'
import { Composer, COMPOSER_PAD_X } from '@/components/Composer'
import { Spinner } from '@/components/ui/spinner'
import { Lightbox } from '@/components/Lightbox'
import { FilePreview } from '@/components/files/FilePreview'
import { FileOpenContext } from '@/components/files/FileChip'
import { TransitionReady } from '@/components/Media'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { OfflineBanner, SyncBar } from '@/components/SyncBar'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { COLUMN_COLOR, StatusDot, agentBusy, chatSourceLabel, sourceIcon } from '@/components/status'
import { ThreadList, type OlderPages, type Row, type ThreadListHandle } from './ThreadList'
import { LimitBanner, LimitHeaderChip } from '@/components/LimitIndicator'
import { SUMMARY_PILL_SPACE, SummaryPill, useSummaryPill } from './SummaryPill'
import { archiveCard, clearHighlight, getState, interrupt, isQuick, keptAfterSend, loadOlderMessages, openThread, sendMessage, sessionOf, setColumn, toast, useStore } from '@/lib/store'
import { snoozeFrom } from '@/components/snooze/Snooze'
import { closeThread, showAgents, showArtifacts, showThread } from '@/lib/nav'
import { ArtifactsButton } from '@/components/artifacts/Artifacts'
import { openMenu } from '@/lib/menu'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { HEADER_BUTTON, HEADER_ICON, glyphEdge, useChatPad } from '@/components/ui/page'
import { atTime, clock, t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { LabelButton } from '@/components/places/Places'
import { DetailModeButton } from '@/components/DetailModeButton'
import { askedBetween, CardQuestion, useCardQuestions } from '@/components/boxes/CardQuestions'
import { PeopleBar, PeopleButton, PeopleLine } from '@/components/people/CardPeople'
import { Watching } from '@/components/people/Watching'
import { answersBetween, timeOf } from '@/lib/answers'
import { useAnswerText, useCardHistory } from '@/lib/card-history'
import { useCan, useCardRights } from '@/lib/me'
import { CommandAnswer } from './CommandAnswer'

function ColumnSheet({ open, onClose, current, onPick }: { open: boolean; onClose: () => void; current: Column; onPick: (c: Column | 'auto') => void }) {
  return (
    <BottomSheet open={open} onClose={onClose}>
        <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('Spalte')}</Text>
        {COLUMNS.map((c) => (
          <Pressable accessibilityRole="button" key={c.id} onPress={() => onPick(c.id)} className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent">
            <View className={cn('h-2.5 w-2.5 rounded-full', COLUMN_COLOR[c.id])} />
            <Text className="flex-1 text-touch">{c.label}</Text>
            {current === c.id && <Icon as={Check} size={18} tone="primary" />}
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" onPress={() => onPick('auto')} className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent">
          <View className="h-2.5 w-2.5" />
          <Text className="flex-1 text-touch text-muted-foreground">{t('Automatisch')}</Text>
        </Pressable>
    </BottomSheet>
  )
}

/** Chat tab: the line between the message and its replies. */
function RepliesLine({ n }: { n: number }) {
  return (
    <View className="flex-row items-center gap-3" testID="thread-replies">
      <Text className="text-xs font-medium text-muted-foreground">{n === 1 ? t('1 Antwort') : t('{n} Antworten', { n })}</Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  )
}

/** Who answered an approval or a question, where it was answered. */
function AnswerLine({ entry }: { entry: CardHistory }) {
  return <Text className="text-xs text-muted-foreground" testID="answer-line">{useAnswerText(entry)}</Text>
}

const NO_CHIPS: AgentChip[] = []
// Stable keys also for messages without a database id (the cache keeps only the newest ones, so an
// index would shift when the full history arrives).
const rowKey = (m: ThreadMessage) => m.key ?? (m.id != null ? `m${m.id}` : `t${m.ts ?? 0}-${m.role}-${m.text.length}`)

/** True once the screen's open transition has finished (or after 400 ms at the latest). */
function useTransitionDone(embedded: boolean) {
  const navigation = useNavigation()
  const [done, setDone] = useState(embedded)
  useEffect(() => {
    if (embedded) return
    const timer = setTimeout(() => setDone(true), 400)
    const off = navigation.addListener('transitionEnd' as never, () => { clearTimeout(timer); setDone(true) })
    return () => { clearTimeout(timer); off() }
  }, [navigation, embedded])
  return done
}

/**
 * `bare`: inside a plugin item's detail (its own chat, ADR 0046): no header, the item's composer key and send path.
 */
export function ThreadPane({ sessionId, embedded = false, bare = false, onSend, composerKey, composerNonce = 0, placeholder: composerPlaceholder, composerFooter }: {
  sessionId: string; embedded?: boolean; bare?: boolean
  onSend?: (msg: OutgoingMessage) => Promise<unknown>; composerKey?: string; composerNonce?: number; placeholder?: string; composerFooter?: ReactNode
}) {
  const car = useCarMode()
  const offline = useCarOffline()
  const account = useStore((state) => state.account)
  useEffect(() => () => stopReading(), [sessionId, account, car])
  const session = useStore((s) => sessionOf(s, sessionId))
  const quick = !!session?.quick || isQuick(sessionId)
  const profile = useStore((s) => s.quick.profile)
  const openId = useStore((s) => s.openId)
  const messages = useStore((s) => s.messages)
  const loading = useStore((s) => s.loadingThread)
  const hasMoreOlder = useStore((s) => s.hasMoreOlder)
  const loadingOlder = useStore((s) => s.loadingOlder)
  const highlight = useStore((s) => (s.highlight?.id === sessionId ? s.highlight.msgId : null))
  const streaming = useStore((s) => (s.streaming && s.streaming.id === sessionId ? s.streaming.text : ''))
  const insets = useSafeAreaInsets()
  const [lightbox, setLightbox] = useState<{ uri: string; source: string } | null>(null)
  const [file, setFile] = useState<FileInfo | null>(null)
  const [sheet, setSheet] = useState(false)
  const columnButton = useRef<ComponentRef<typeof View>>(null)
  const snoozeButton = useRef<ComponentRef<typeof View>>(null)
  const list = useRef<ThreadListHandle>(null)
  const archived = useStore((s) => !!sessionOf(s, sessionId)?.archivedAt)
  const ready = useTransitionDone(embedded)
  const rights = useCardRights(session)
  const mayCommand = useCan('ace.manage')
  const asked = useCardQuestions(sessionId)
  const history = useCardHistory(sessionId, session?.pending?.map((p) => p.promptId).join())
  const chips = session?.agents?.length ? session.agents : NO_CHIPS
  // A post of the system bot (ADR 0034): replies go to it; "continue as a normal chat" sends to Hermes instead.
  const botName = (session as QuickChat | undefined)?.bot?.name ?? null
  const opensChat = !!(session as QuickChat | undefined)?.bot?.opensChat
  const [handoffPicked, setHandoff] = useState(false)
  const handoff = opensChat || handoffPicked

  useEffect(() => { if (openId !== sessionId) openThread(sessionId) }, [sessionId])
  // Leaving the thread screen: stop treating it as open (live messages, toasts for its own turns).
  useEffect(() => () => { if (!embedded && getState().openId === sessionId) openThread(null) }, [sessionId, embedded])

  // Newest first: row 0 sits at the bottom, right above the composer.
  const requests = useRequests(sessionId, (session?.pending ?? []).map((prompt) => ({
    key: prompt.promptId,
    content: <PendingPrompt key={prompt.promptId} sessionId={sessionId} prompt={prompt} />,
  })))
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = []
    if (session?.pending?.length) out.push({ key: 'prompts', kind: 'prompts' })
    if (streaming) out.push({ key: 'stream', kind: 'stream', text: streaming })
    // Chat tab: the message, then a line with the number of replies, then the replies (like Slack's thread).
    // Only once the thread is loaded back to its message (older pages pending: not the first one yet).
    // A post of the system bot: its message opens the thread, every later message (the user's, its answers)
    // is a reply of the conversation (ADR 0034).
    const first = quick && !hasMoreOlder ? (botName ? 0 : messages.findIndex((m) => m.role === 'user')) : -1
    const replies = first >= 0 ? (botName ? messages.length - 1 : threadSummary(messages).replies) : 0
    // Two or more tool calls in a row: one card (lib/tool-group.ts), keyed by its first call.
    const runEnd = new Map(toolRuns(messages).map(([a, b]) => [b - 1, a]))
    let next = Infinity
    for (let i = messages.length - 1; i >= 0; i--) {
      const start = runEnd.get(i)
      const at = timeOf(messages, start ?? i)
      for (const q of askedBetween(asked, at, next)) out.push({ key: `question-${q.id}`, kind: 'question', q })
      for (const entry of answersBetween(history, at, next)) out.push({ key: `answer-${entry.at}-${entry.action}`, kind: 'answer', entry })
      next = at
      if (start != null) {
        out.push({ key: `tools-${rowKey(messages[start])}`, kind: 'tools', ms: messages.slice(start, i + 1) })
        if (first >= start && first <= i && replies) out.push({ key: 'replies', kind: 'replies', n: replies })
        i = start
        continue
      }
      if (i === first && replies) out.push({ key: 'replies', kind: 'replies', n: replies })
      out.push({ key: rowKey(messages[i]), kind: 'msg', m: messages[i] })
    }
    return out
  }, [messages, streaming, session?.pending, quick, hasMoreOlder, botName, history, asked])

  // Paging back through a long thread (lib/thread-window.ts).
  const older = useMemo<OlderPages>(() => ({ more: hasMoreOlder, loading: loadingOlder, load: (beforePrepend) => loadOlderMessages(sessionId, beforePrepend) }), [hasMoreOlder, loadingOlder, sessionId])
  // A search hit: its row is scrolled into view and marked for a few seconds.
  const hit = highlight == null ? undefined : messages.find((m) => m.id === highlight && !m.key) ?? messages.find((m) => m.id === highlight)
  // A hit inside a card of tool calls: the card.
  const focusKey = hit ? (rows.find((r) => r.kind === 'tools' && r.ms.includes(hit))?.key ?? rowKey(hit)) : null
  useEffect(() => {
    if (!focusKey) return
    const timer = setTimeout(clearHighlight, 6000)
    return () => clearTimeout(timer)
  }, [focusKey])

  const pickColumn = (c: Column | 'auto') => { haptic('select'); setSheet(false); setColumn(sessionId, c) }
  const columnMenu = () => {
    if (!embedded) { setSheet(true); return }
    columnButton.current?.measureInWindow((x, y, w, h) => {
      openMenu([
        ...COLUMNS.map((c) => ({ id: c.id, text: c.label, checked: session?.column === c.id && session?.override })),
        '-' as const,
        { id: 'auto', text: t('Automatisch'), checked: !session?.override },
      ], { x: x + w, y: y + h, align: 'right' }, (id) => pickColumn(id as Column | 'auto'))
    })
  }

  // Snooze (ADR 0026; Chat-tab threads too, ADR 0027): the picks as a menu under the clock (wide), the sheet on a phone.
  const snoozeMenu = () => {
    if (!session) return
    if (!embedded) { snoozeFrom(session); return }
    snoozeButton.current?.measureInWindow((x, y, w, h) => snoozeFrom(session, { x: x + w, y: y + h, align: 'right' }))
  }

  const openImage = useCallback((uri: string, source: string) => setLightbox({ uri, source }), [])
  const openFile = useCallback((f: FileInfo) => setFile(f), [])
  // The composer's send path, also used by the Summary pill.
  const submit = async (msg: OutgoingMessage) => {
    if (offline) return false
    if (onSend) return onSend(msg)
    if (botName && !handoff && (msg.images.length || msg.audio || msg.files?.length)) {
      toast(t('Bilder, Dateien und Sprache gehen nur in einem normalen Chat: „Als normalen Chat fortsetzen“'), 'error')
      return false
    }
    const next = await sendMessage(sessionId, botName && handoff ? { ...msg, handoff: true } : msg)
    if (!next) return false // not delivered: the composer keeps the message (and a voice take)
    if (next !== sessionId) showThread(next, { replace: true })
    const kept = keptAfterSend(sessionId)
    return kept === 'all' ? false : kept
  }
  const summary = useSummaryPill(sessionId, session?.draft ? 0 : messages.length, !!session?.running || !!session?.pending?.length)

  // The pane next to the board on a touch screen: 44 px buttons would leave the title no room, so they get their own row.
  const twoRows = embedded && !D && !car
  const [tools, setTools] = useState(false)
  const agents = session?.agents?.length || 0
  const agentsRunning = session?.agents?.filter((a) => agentBusy(a.state) && a.rel !== 'watches').length || 0
  const agentsWaiting = session?.agents?.filter((a) => a.state === 'needs-attention').length || 0
  // The header's parts: one row beside the board (embedded), two rows on a screen of its own.
  const edge = useChatPad(embedded)
  const local = !session || session.id.startsWith('local:')
  const title = quick ? (
    // Chat tab: "Thread" and where it belongs (Chat · profile), Hermes' title of the session below.
    <View className={cn('min-w-0 gap-0.5', twoRows ? 'w-full' : 'flex-1', embedded ? 'pl-2 pt-1' : 'pl-1')}>
      <View className="flex-row items-center gap-2">
        {session && <StatusDot column={session.column} running={session.running} pending={!!session.pending?.length} />}
        <Text className={cn('font-semibold', embedded ? 'text-touch' : 'text-title')}>{t('Thread')}</Text>
        <Icon as={MessagesSquare} size={12} tone="muted-foreground" />
        <Text className="shrink text-xs text-muted-foreground" numberOfLines={1}>{t('Chat')}{profile ? ` · ${profile.label}` : ''}</Text>
      </View>
      {!!session?.title && <Text className={cn('text-xs text-muted-foreground', embedded && 'pl-4')} numberOfLines={1} selectable>{session.title}</Text>}
    </View>
  ) : embedded ? (
    // Desktop split: the web UI's thread header (title on up to two lines, source · created below; the id is in the card's menu).
    <View className={cn('min-w-0 gap-0.5 pl-2 pt-1', twoRows ? 'w-full' : 'flex-1')}>
      <View className="flex-row items-start gap-2">
        {session && <StatusDot column={session.column} running={session.running} pending={!!session.pending?.length} className="mt-[6px]" />}
        <Text className="flex-1 text-touch font-semibold leading-5" numberOfLines={2} selectable>{session?.title || t('Ohne Titel')}</Text>
      </View>
      {session && (
        <View className="flex-row items-center gap-2 pl-4">
          <View className="flex-row items-center gap-1"><Icon as={sourceIcon(session.source)} size={12} tone="muted-foreground" /><Text className="text-xs text-muted-foreground">{chatSourceLabel(session.source)}</Text></View>
          <Text className="text-xs tabular-nums text-muted-foreground">{clock(session.createdAt)}</Text>
        </View>
      )}
      {session && <PeopleLine s={session} />}
    </View>
  ) : (
    <View className="min-w-0 flex-1 flex-row items-center gap-2 pl-1">
      {session && <StatusDot column={session.column} running={session.running} pending={!!session.pending?.length} />}
      <Text className="min-w-0 flex-1 text-touch font-semibold leading-[22px]" numberOfLines={2} maxFontSizeMultiplier={1.3} testID="thread-title">{session?.title || t('Ohne Titel')}</Text>
    </View>
  )
  // On a screen of its own the limit's icon starts on the edge (-ml-1.5 takes back the chip's own px-1.5).
  const limitChip = session?.limit && <View className={car ? undefined : embedded ? 'h-8 justify-center' : 'min-w-0 shrink -ml-1.5 overflow-hidden'}><LimitHeaderChip limit={session.limit} /></View>
  const agentsChip = agents > 0 && <View className={car ? 'pr-1' : embedded ? 'h-8 justify-center' : 'shrink-0'}><AgentsButton count={agents} running={agentsRunning} waiting={agentsWaiting} desktop={embedded} onPress={() => showAgents(sessionId)} /></View>
  // The chat's artifacts (ADR 0044): the files it delivered, from the card's count; hidden at 0.
  const artifactsChip = (session?.artifacts || 0) > 0 && <View className={car ? 'pr-1' : embedded ? 'h-8 justify-center' : 'shrink-0'}><ArtifactsButton count={session!.artifacts!} desktop={embedded} onPress={() => showArtifacts(sessionId)} /></View>
  const iconButton = embedded || car ? undefined : HEADER_ICON
  // Archive (Chat tab ADR 0026, board ADR 0028); drafts are deleted, not archived.
  const archiveButton = session && rights.change && !local && !session.draft && (
    <Button variant="ghost" size={embedded ? 'icon-sm' : 'icon'} style={iconButton} onPress={() => archiveCard(sessionId, !archived)} accessibilityLabel={archived ? t('Wiederherstellen') : t('Archivieren')} testID="thread-archive" {...({ dataSet: { tip: archived ? t('Wiederherstellen') : t('Archivieren') } } as object)}>
      <Icon as={archived ? ArchiveRestore : Archive} size={embedded ? 16 : 20} />
    </Button>
  )
  const snoozeButton_ = session && rights.change && !local && (
    <View ref={snoozeButton} collapsable={false}>
      <Button variant="ghost" size={embedded ? 'icon-sm' : 'icon'} style={iconButton} onPress={snoozeMenu} accessibilityLabel={t('Snoozen')} testID="thread-snooze" {...({ dataSet: { tip: session.snoozedUntil ? t('Gesnoozt bis {when}', { when: atTime(session.snoozedUntil) }) : t('Snoozen') } } as object)}>
        <Icon as={AlarmClock} size={embedded ? 16 : 20} tone={session.snoozedUntil ? 'primary' : 'foreground'} />
      </Button>
    </View>
  )
  // The card's label (ADR 0038): board chats only, not drafts' local placeholders.
  const labelShown = !quick && !!session && rights.change && !local
  const labelButton = labelShown && <LabelButton sessionId={sessionId} labelId={session!.label} embedded={embedded} />
  const columnButton_ = !quick && rights.change && (
    <View ref={columnButton} collapsable={false}>
      <Button variant="ghost" size={embedded ? 'icon-sm' : 'icon'} style={iconButton} disabled={offline} onPress={columnMenu} accessibilityLabel={t('Spalte')}><Icon as={Columns3} size={embedded ? 16 : 20} /></Button>
    </View>
  )
  const composerInset = embedded || D ? undefined : { paddingHorizontal: Math.max(0, edge - COMPOSER_PAD_X) }
  const chipsShown = !!session?.limit || agents > 0 || (session?.artifacts || 0) > 0
  const actionsShown = !!archiveButton || !!snoozeButton_ || labelShown || !!columnButton_
  return (
    <View className="flex-1 bg-background" testID={bare ? 'item-chat-thread' : undefined}>
      {!bare && (embedded || car ? (
        <View className={cn('flex-row border-b border-border', car ? 'flex-wrap items-center gap-2 px-4 py-2' : 'items-start gap-1 px-2 py-2', twoRows && 'flex-wrap items-center')} style={embedded ? undefined : { paddingTop: insets.top + 2 }}>
          {!embedded && <Button variant="ghost" size="icon" onPress={closeThread} accessibilityLabel={t('Zurück')}><Icon as={ArrowLeft} /></Button>}
          {title}
          {car && <Button variant="outline" size="icon" accessibilityLabel={t('Mehr')} onPress={() => setTools(!tools)}><Icon as={Ellipsis} /></Button>}
          {car && embedded && <Button variant="ghost" size="icon" onPress={closeThread} accessibilityLabel={t('Schließen')}><Icon as={X} /></Button>}
          {car && tools && <View className="w-full" />}
          {(!car || tools) && <>
            {limitChip}
            {agentsChip}
            {artifactsChip}
            {archiveButton}
            {snoozeButton_}
            {labelButton}
            {embedded && !botName && session && !session.id.startsWith('local:') && <PeopleButton s={session} />}
            {columnButton_}
            {twoRows && <View className="flex-1" />}
            {embedded && <DetailModeButton />}
          </>}
          {!car && <Button variant="ghost" size="icon-sm" onPress={closeThread} accessibilityLabel={`${t('Schließen')}`} {...({ dataSet: { tip: `${t('Schließen')}  Esc` } } as object)}><Icon as={X} size={16} /></Button>}
        </View>
      ) : (
        // A screen of its own (phone, tablet): back and title on the first row, the title with the whole width;
        // chips left and the actions right on a second one, only when there is something in it. The back arrow's
        // and the last action's glyphs and the chips' edge sit on the page's edge (PHONE_EDGE on a phone).
        <View className="border-b border-border" style={{ paddingTop: insets.top + 2 }} testID="thread-header">
          <View className="flex-row items-center gap-1" style={{ paddingLeft: glyphEdge(edge), paddingRight: edge, minHeight: HEADER_BUTTON }}>
            <Button variant="ghost" size="icon" style={HEADER_ICON} onPress={closeThread} accessibilityLabel={t('Zurück')}><Icon as={ArrowLeft} /></Button>
            {title}
          </View>
          {(chipsShown || actionsShown) && (
            <View className="flex-row items-center gap-2" style={{ paddingLeft: edge, paddingRight: actionsShown ? glyphEdge(edge) : edge, minHeight: HEADER_BUTTON }} testID="thread-header-bar">
              {/* One line: the limit's time gives way first (its banner above the composer has it in full). */}
              <View className="min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden py-1">
                {limitChip}
                {agentsChip}
                {artifactsChip}
              </View>
              <View className="flex-row items-center">
                {archiveButton}
                {snoozeButton_}
                {labelButton}
                {columnButton_}
              </View>
            </View>
          )}
        </View>
      ))}
      {!bare && !embedded && !botName && session && !session.id.startsWith('local:') && <PeopleBar s={session} />}
      {!bare && <SyncBar />}
      {car && !embedded && <OfflineBanner />}
      {/* Phone: the composer right above the keyboard (KeyboardAvoider: RN's KeyboardAvoidingView pads too
          little under a header); the home indicator's inset only while the keyboard is closed. */}
      <KeyboardAvoider className="flex-1" enabled={!embedded} restInset={embedded ? 0 : insets.bottom} onShow={() => list.current?.scrollToNewest()}>
        {/* The Summary pill floats over the bottom of the list (inside its box), not out of the composer:
            Android only draws and hit-tests children inside their parent, and a percentage offset there
            ignores the parent's safe-area padding (the pill sank behind the composer). */}
        <View className="min-h-0 flex-1">
          {loading && !messages.length ? (
            <View className="flex-1 items-center justify-center"><ActivityIndicator /></View>
          ) : (
            <TransitionReady.Provider value={ready}>
              <FileOpenContext.Provider value={openFile}>
                <ThreadList
                  ref={list}
                  rows={rows}
                  renderRow={(item) => item.kind === 'msg'
                    ? item.key === focusKey
                      ? <View testID="thread-highlight" className="-m-1.5 rounded-lg border border-warning/60 bg-warning/10 p-1.5"><MessageView m={item.m} sessionId={sessionId} chips={chips} onImage={openImage} /></View>
                      : <MessageView m={item.m} sessionId={sessionId} chips={chips} onImage={openImage} />
                    : item.kind === 'tools'
                      ? item.key === focusKey
                        ? <View testID="thread-highlight" className="-m-1.5 rounded-lg border border-warning/60 bg-warning/10 p-1.5"><ToolGroup ms={item.ms} waiting={!!session?.pending?.length} /></View>
                        : <ToolGroup ms={item.ms} waiting={!!session?.pending?.length} />
                    : item.kind === 'stream'
                      ? <View className="opacity-90"><Markdown chat text={stripMediaTags(session?.itemChat ? stripUpdates(item.text) : item.text)} /></View>
                      : item.kind === 'replies'
                      ? <RepliesLine n={item.n} />
                      : item.kind === 'answer'
                      ? <AnswerLine entry={item.entry} />
                      : item.kind === 'question'
                      ? <CardQuestion q={item.q} />
                      : <View className="gap-3">{requests}</View>}
                  footer={session?.initialPrompt && !messages.length ? <Text className="text-center text-sm text-muted-foreground">„{session.initialPrompt}“</Text> : undefined}
                  bottomInset={summary.state === 'hidden' ? 0 : SUMMARY_PILL_SPACE}
                  older={older}
                  focusKey={focusKey}
                  padX={edge}
                />
              </FileOpenContext.Provider>
            </TransitionReady.Provider>
          )}
          {rights.write && <SummaryPill state={summary.state} onPress={() => summary.run((text) => submit({ text, images: [], audio: null }))} />}
        </View>
        <View className="bg-background">
          {session?.limit && !session.pending?.length && (embedded || D ? <LimitBanner limit={session.limit} className="mx-3 mt-2" /> : <View style={{ paddingHorizontal: edge }}><LimitBanner limit={session.limit} className="mt-2" /></View>)}
          {!!botName && rights.write && (
            <View className={cn('flex-row flex-wrap items-center gap-2 pt-2', (embedded || D) && 'px-4')} style={embedded || D ? undefined : { paddingHorizontal: edge }} testID="bot-reply-target">
              {!!session?.running && (
                <View className="flex-row items-center gap-1.5" testID="bot-answering">
                  <Spinner /><Text className="text-label text-muted-foreground">{t('{name} antwortet …', { name: botName })}</Text>
                  <Text className="text-label text-muted-foreground">·</Text>
                </View>
              )}
              <Text className="text-label text-muted-foreground">{handoff ? t('Antwort startet einen normalen Chat') : t('Antwort geht an {name}', { name: botName })}</Text>
              {!opensChat && <Pressable onPress={() => { haptic('select'); setHandoff((h) => !h) }} accessibilityRole="switch" accessibilityState={{ checked: handoff }} aria-checked={handoff} testID="bot-handoff"
                className={cn('flex-row items-center gap-1 rounded-md px-1.5 web:hover:bg-muted', embedded ? 'py-0.5' : 'min-h-9 py-1')}>
                <Icon as={handoff ? Undo2 : MessagesSquare} size={12} tone="primary" />
                <Text className="text-label font-medium text-primary">{handoff ? t('Doch an {name}', { name: botName }) : t('Als normalen Chat fortsetzen')}</Text>
              </Pressable>}
            </View>
          )}
          {rights.write && composerFooter}
          <View style={composerInset}><CommandAnswer sessionId={sessionId} /></View>
          {/* The composer pads itself (COMPOSER_PAD_X); a tablet's wider edge adds the rest. */}
          {rights.write ? <View style={composerInset}><Composer
            key={`${composerKey || sessionId}:${composerNonce}`}
            draftKey={composerKey || sessionId}
            autoFocus={embedded && !bare}
            // While the bot answers, the composer waits; there is nothing to stop on the user's side.
            running={botName || !rights.change ? false : session?.running}
            onStop={() => interrupt(sessionId)}
            onSend={submit}
            // A draft has no session yet; what goes to the system bot or to a plugin's item is no command.
            commandsOf={mayCommand && !onSend && !botName && session && !session.draft && !session.id.startsWith('local:') ? sessionId : undefined}
            placeholder={composerPlaceholder || (botName && !handoff ? t('{name} antworten …', { name: botName }) : undefined)}
          /></View> : <Watching />}
        </View>
      </KeyboardAvoider>
      {!embedded && <ColumnSheet open={sheet} onClose={() => setSheet(false)} current={session?.column || 'new'} onPick={pickColumn} />}
      <Lightbox uri={lightbox?.uri ?? null} source={lightbox?.source} onClose={() => setLightbox(null)} />
      <FilePreview file={file} onClose={() => setFile(null)} />
    </View>
  )
}
