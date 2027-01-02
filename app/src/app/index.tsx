import { useCarMode } from '@/lib/car-mode'
import { CarHeader } from '@/components/CarHeader'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Pressable, RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native'
import { Pager, type PagerHandle } from '@/components/Pager'
import { FlashList } from '@shopify/flash-list'
import { Redirect, router, type Href } from 'expo-router'
import { demoArgHref } from '@/lib/demo-arg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ellipsis, LogIn, Plus, Search, Settings, WifiOff } from 'lucide-react-native'
import { COLUMNS, type Session } from '@shared/types'
import { BrandTile } from '@/components/BrandTile'
import { ConnectionDot } from '@/components/ConnectionDot'
import { Text } from '@/components/ui/text'
import { AceWaiting } from '@/components/ace/AceWaiting'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { BAR_TOP, BOTTOM_BAR, HEADER_ICON, PAGE_PAD, TabArea, TabPage, glyphEdge, usePage } from '@/components/ui/page'
import { ArtifactsTab } from '@/components/artifacts/Artifacts'
import { SetupCards } from '@/components/setup/SetupCards'
import { SessionCard } from '@/components/SessionCard'
import { LoadMoreFooter, onColumnScroll } from '@/components/LoadMore'
import { ColumnTabs } from '@/components/board/ColumnTabs'
import { EmptyBoard, useBoardEmpty } from '@/components/board/EmptyBoard'
import { Inbox } from '@/components/Inbox'
import { Library } from '@/components/library/Library'
import { UpdateBanner, useUpdateBannerSpace } from '@/components/UpdateBanner'
import { NoAiBanner } from '@/components/NoAiBanner'
import { OfflineBanner, SyncBar } from '@/components/SyncBar'
import { badgeCount, bootstrap, exitDemo, loadSessions, prefetchThread, setPrefs, setTab, useStore, type Tab } from '@/lib/store'
import { useTabs, useMayOpenTab, type TabDef } from '@/lib/tabs'
import { useCan } from '@/lib/me'
import { pluginTabHints, splitBottomBar } from '@/lib/bottom-bar'
import { BottomSheet, SheetItem, SheetTitle } from '@/components/ui/bottom-sheet'
import { PluginTab } from '@/components/plugins/PluginTab'
import { QuickChat } from '@/components/chat/QuickChat'
import { archivable, groupSessions, snoozedCount } from '@/lib/board'
import { useSetupCards, type SetupId } from '@/lib/box-setup'
import { useBoardFilter } from '@/lib/places'
import { SnoozedFilter } from '@/components/snooze/Snooze'
import { ArchiveAllButton, ArchivedFilter, openItemActions } from '@/components/archive/Archive'
import { layoutFor, showNewChat, showSearch, showSettings, showThread } from '@/lib/nav'
import { OtherAccounts } from '@/components/settings/AccountsSection'
import { DesktopHome } from '@/components/desktop/DesktopHome'
import { Tour } from '@/components/Tour'
import { tourTarget } from '@/lib/tour'
import { BoardBar, BoardColumns, cardMenu } from '@/components/desktop/BoardColumns'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { perfStart } from '@/lib/perf'
import { shadow } from '@/lib/shadow'
import { COLUMN_COLOR } from '@/components/status'
import { LabelFilterBar, ProjectSwitcher } from '@/components/places/Places'

function Header() {
  const demo = useStore((s) => s.demo)
  const tab = useStore((s) => s.tab)
  const tabs = useTabs()
  const insets = useSafeAreaInsets()
  const snoozed = useStore((s) => snoozedCount(s.sessions))
  const showSnoozed = useStore((s) => s.showSnoozed)
  const archived = useStore((s) => s.boardArchive.count)
  const showArchived = useStore((s) => s.showBoardArchived)
  // The tablet's board has the switcher in its own bar (BoardBar).
  const phone = layoutFor(useWindowDimensions().width) === 'phone'
  const places = useStore((s) => !!s.places) && phone
  // Touch: the title on the page's edge (PHONE_EDGE on a phone, the tablet's 20), the last button's glyph too.
  const { pad } = usePage()
  return (
    <View className={cn('flex-row items-center gap-1 border-b border-border bg-background pb-1', D && 'px-2')} style={D ? { paddingTop: insets.top + 4 } : { paddingTop: insets.top + 4, paddingLeft: pad, paddingRight: glyphEdge(pad) }}>
      <View className={cn('min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden', D && 'pl-2')}>
        {/* The web UI's brand: logo tile + name; the inbox and plugin tabs show their own title. */}
        {tab !== 'board'
          ? <Text className="text-title font-semibold" numberOfLines={1}>{tab === 'inbox' ? 'Inbox' : tabs.find((x) => x.id === tab)?.label || 'Plugin'}</Text>
          : <>
            <BrandTile size={28} />
            {/* With projects (ADR 0038) the board's title is its project, and a tap switches it. */}
            {places ? <ProjectSwitcher wide={false} /> : <Text className="shrink-0 text-title font-semibold tracking-tight" numberOfLines={1}>Agentbox</Text>}
          </>}
        <ConnectionDot className="h-2 w-2" />
        {demo && (
          <Pressable onPress={async () => { await exitDemo(); router.replace('/signin') }} accessibilityRole="button" accessibilityLabel={t('Demo beenden')} hitSlop={8} className="ml-1 shrink flex-row items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1">
            <Text className="text-xs font-semibold text-primary">{t('Demo')}</Text>
            <Text className="shrink text-xs text-primary" numberOfLines={1}>· {t('beenden')}</Text>
          </Pressable>
        )}
      </View>
      {/* The board's filter for snoozed cards (ADR 0026), once there are any (or it is on). */}
      {tab === 'board' && (snoozed > 0 || showSnoozed) && <SnoozedFilter count={snoozed} compact />}
      {/* …and for archived cards (ADR 0028), the same way. */}
      {tab === 'board' && (archived > 0 || showArchived) && <ArchivedFilter count={archived} compact />}
      <Button variant="ghost" size="icon" style={D ? undefined : HEADER_ICON} onPress={showSearch} accessibilityLabel={t('Suche')}><Icon as={Search} /></Button>
      <Button variant="ghost" size="icon" style={D ? undefined : HEADER_ICON} onPress={() => showSettings()} accessibilityLabel={t('Einstellungen')} testID="header-settings" ref={tourTarget('header-settings')}><Icon as={Settings} /></Button>
    </View>
  )
}

const BOARD_TABS = COLUMNS.map((c) => ({ id: c.id, label: c.label, dot: COLUMN_COLOR[c.id] }))

/** One column: its own list, own scroll position and pull to refresh. Done starts with "Archive all" (ADR 0028). */
const ColumnPage = memo(function ColumnPage({ list, done, setup, selected }: { selected?: string; list: Session[]; done?: boolean; setup?: SetupId[] }) {
  const car = useCarMode()
  const columns = usePage().width >= 1200 && car ? 2 : 1
  const [refreshing, setRefreshing] = useState(false)
  return (
    <FlashList
      key={columns}
      numColumns={columns}
      data={list}
      keyExtractor={sessionKey}
      contentContainerStyle={COLUMN_CONTENT}
      extraData={selected}
      renderItem={renderCard}
      ListHeaderComponent={done ? <DoneHeader list={list} /> : setup?.length ? <View style={EDGE}><SetupCards ids={setup} className={list.length ? 'pb-2.5' : undefined} /></View> : undefined}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await loadSessions(); setRefreshing(false) }} />}
      onScroll={onColumnScroll}
      scrollEventThrottle={100}
      ListFooterComponent={LoadMoreFooter}
      ListEmptyComponent={setup?.length ? undefined : <Text className="py-16 text-center text-muted-foreground">{t('Keine Chats in dieser Spalte.')}</Text>}
    />
  )
})
// Stable list props (FlashList v2 re-renders its rows when they change) and a memo'd row: a card renders
// again only when its session or selection changes. Each row carries the gap below it (pb-2.5)
// instead of FlashList's ItemSeparatorComponent, which hangs on the neighbour and is not in the row's first
// measured height; the end padding gives that gap back.
const COLUMN_CONTENT = { paddingTop: 12, paddingBottom: 134 }
// The phone board is always compact: its cards on the page's edge (PHONE_EDGE on touch).
const EDGE = { paddingHorizontal: PAGE_PAD.compact }
const sessionKey = (s: Session) => s.id
const ColumnCard = memo(function ColumnCard({ session, selected }: { session: Session; selected: boolean }) {
  const open = useCallback(() => showThread(session.id), [session.id])
  const actions = useCallback(() => { prefetchThread(session.id); openItemActions(session) }, [session])
  return <View className={selected ? 'rounded-xl border border-primary' : undefined} style={EDGE}><SessionCard s={session} onPress={open} onLongPress={actions} onMenu={(left, top) => cardMenu(session, { x: left, y: top })} /></View>
})
const renderCard = ({ item, extraData }: { item: Session; extraData?: string }) =>
  <View className="pb-2.5"><ColumnCard session={item} selected={extraData === item.id} /></View>
function DoneHeader({ list }: { list: Session[] }) {
  const cards = archivable(list)
  if (!cards.length) return null
  // The button's text ends on the cards' edge: -mr-3 takes back its own padding (both in rem, so on every platform).
  return D
    ? <View className="-mt-1 mb-1 flex-row justify-end px-2"><ArchiveAllButton cards={cards} /></View>
    : <View className="-mt-1 mb-1 flex-row justify-end" style={EDGE}><ArchiveAllButton cards={cards} className="-mr-3" /></View>
}

/** Tablet / narrow window: two columns side by side, the others a snap-scroll away. */
const TwoColumnBoard = memo(function TwoColumnBoard() {
  const sessions = useStore((s) => s.sessions)
  const openId = useStore((s) => s.openId)
  const showSnoozed = useStore((s) => s.showSnoozed)
  const archive = useStore((s) => s.boardArchive)
  const showArchived = useStore((s) => s.showBoardArchived)
  const filter = useBoardFilter()
  const { lists, snoozed } = useMemo(() => groupSessions(sessions, showSnoozed, showArchived ? archive.items : null, filter), [sessions, showSnoozed, showArchived, archive.items, filter])
  return <><BoardBar snoozed={snoozed} archived={archive.count} /><BoardColumns lists={lists} visible={2} selection={null} openId={openId} /></>
})

/** The board on a phone: the four columns as a horizontal pager (swipe with snap), tabs in sync. */
const Board = memo(function Board({ selected }: { selected?: string }) {
  const sessions = useStore((s) => s.sessions)
  const car = useCarMode()
  const column = useStore((s) => s.column)
  const index = Math.max(0, COLUMNS.findIndex((c) => c.id === column))
  const pager = useRef<PagerHandle>(null)
  const page = useRef(index)
  const [shown, setShown] = useState(index)
  const position = useRef(new Animated.Value(index)).current
  const offset = useRef(new Animated.Value(0)).current
  const progress = useMemo(() => Animated.add(position, offset), [])

  const showSnoozed = useStore((s) => s.showSnoozed)
  const archive = useStore((s) => s.boardArchive.items)
  const showArchived = useStore((s) => s.showBoardArchived)
  const filter = useBoardFilter()
  const { lists, counts, pending } = useMemo(() => groupSessions(sessions, showSnoozed, showArchived ? archive : null, filter), [sessions, showSnoozed, showArchived, archive, filter])

  const setup = useSetupCards()
  const tabCounts = useMemo(() => ({ ...counts, new: counts.new + setup.length }), [counts, setup])

  // Column changed elsewhere (first load picks the first non-empty one): follow without animation.
  useEffect(() => {
    if (page.current === index) return
    page.current = index
    setShown(index)
    pager.current?.setPageWithoutAnimation(index)
  }, [index])

  if (useBoardEmpty()) return <EmptyBoard />
  return (
    <View className="flex-1" testID="board-pager">
      <ColumnTabs columns={BOARD_TABS} counts={tabCounts} pending={pending} page={shown} progress={progress} onPick={(i) => { haptic('select'); pager.current?.setPage(i) }} />
      {!car && <LabelFilterBar className="border-b border-border" />}
      <Pager
        ref={pager}
        initialPage={index}
        position={position}
        offset={offset}
        onPageSelected={(i) => {
          if (i === page.current) return
          page.current = i
          setShown(i)
          haptic('select')
          setPrefs({ column: COLUMNS[i].id })
        }}
      >
        {COLUMNS.map((c) => <View key={c.id} collapsable={false} className="flex-1"><ColumnPage selected={selected} list={lists[c.id]} done={c.id === 'done'} setup={c.id === 'new' ? setup : undefined} /></View>)}
      </Pager>
    </View>
  )
})

const BAR_ITEM = { height: BOTTOM_BAR }
/** One tab of the bottom bar: icon over label, tinted while selected; the inbox carries its badge. */
function BarItem({ id, icon, label, selected, badge, onPress }: { id: string; icon: TabDef['icon']; label: string; selected: boolean; badge?: number; onPress: () => void }) {
  return (
    <Pressable ref={tourTarget(`tab-${id}`)} testID={`tab-${id}`} onPress={() => { haptic('select'); onPress() }} className="flex-1 items-center justify-center gap-0.5" style={BAR_ITEM} accessibilityRole="tab" aria-selected={selected} accessibilityLabel={label}>
      <View>
        <Icon as={icon} size={22} tone={selected ? 'primary' : 'muted-foreground'} />
        {!!badge && badge > 0 && (
          <View className="absolute -right-2.5 -top-1.5 min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1"><Text className="text-meta font-semibold text-primary-foreground" maxFontSizeMultiplier={1.3}>{badge > 99 ? '99+' : badge}</Text></View>
        )}
      </View>
      <Text className={cn('text-xs', selected ? 'font-medium text-primary' : 'text-muted-foreground')} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
    </Pressable>
  )
}

/**
 * Phone and tablet: always the four home tabs, then "More" (always there, ADR 0044). It opens a sheet with the
 * Artifacts tab in its first row, then the plugin tabs and "Manage plugins"; while one of them is open, "More" is
 * the selected tab (label and icon stay: the header already names the tab).
 */
function BottomBar() {
  const tab = useStore((s) => s.tab)
  const badge = useStore((s) => badgeCount(s))
  const catalog = useStore((s) => s.plugins)
  const tabs = useTabs()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const [sheet, setSheet] = useState(false)
  const { main, more, plugins } = useMemo(() => splitBottomBar(tabs), [tabs])
  const home = more.filter((x) => !x.plugin)
  const hints = useMemo(() => pluginTabHints(plugins, Object.fromEntries(catalog.map((p) => [p.id, p.name]))), [plugins, catalog])
  useMayOpenTab()
  const managePlugins = useCan('apps.manage')
  const inMore = more.some((x) => x.id === tab)
  const pick = (id: Tab) => { haptic('select'); setSheet(false); setTab(id) }
  return (
    <View className="flex-row border-t border-border bg-background" style={{ paddingBottom: insets.bottom }} accessibilityRole="tablist">
      {main.map((x) => <BarItem key={x.id} id={x.id} icon={x.icon} label={x.label} selected={tab === x.id} badge={x.id === 'inbox' ? badge : undefined} onPress={() => setTab(x.id)} />)}
      <BarItem id="more" icon={Ellipsis} label={t('Mehr')} selected={inMore} onPress={() => { perfStart('sheet:more-sheet'); setSheet(true) }} />
      <BottomSheet open={sheet} onClose={() => setSheet(false)} testID="more-sheet">
        <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
          {home.map((x) => <SheetItem key={x.id} icon={x.icon} label={x.label} selected={tab === x.id} onPress={() => pick(x.id)} testID={`more-sheet-${x.id}`} />)}
          {plugins.length > 0 && <><View className="my-1 h-px bg-border" /><SheetTitle>{t('Plugins')}</SheetTitle></>}
          {plugins.map((x) => <SheetItem key={x.id} icon={x.icon} label={x.label} hint={hints[x.id]} selected={tab === x.id} onPress={() => pick(x.id)} testID={`more-sheet-${x.id}`} />)}
        </ScrollView>
        {managePlugins && <><View className="my-1 h-px bg-border" /><SheetItem icon={Settings} label={t('Plugins verwalten')} quiet onPress={() => { setSheet(false); showSettings('plugins') }} testID="more-sheet-manage" /></>}
      </BottomSheet>
    </View>
  )
}


function Offline() {
  const auth = useStore((s) => s.auth)
  const error = useStore((s) => s.error)
  const server = useStore((s) => s.accounts.find((a) => a.id === s.account)?.server)
  const refused = auth === 'refused'
  const signIn = () => router.push({ pathname: '/signin', params: { add: '1', ...(server && { server }) } })
  return (
    <View className="flex-1 items-center justify-center gap-4 p-8">
      <Icon as={refused ? LogIn : WifiOff} size={36} tone="muted-foreground" />
      <Text className="text-center text-lg font-semibold">{refused ? t('Dieses Gerät ist abgemeldet') : t('Deine Agentbox antwortet gerade nicht')}</Text>
      <Text className="max-w-[420px] text-center text-sm leading-5 text-muted-foreground">
        {refused ? t('Jemand hat es aus der Agentbox entfernt, oder dein Zugang wurde beendet. Melde dich neu an.') : error || ''}
      </Text>
      <Button onPress={refused ? signIn : () => bootstrap()}><Text>{refused ? t('Neu anmelden') : t('Erneut verbinden')}</Text></Button>
      <Button variant="outline" onPress={refused ? () => bootstrap() : signIn}><Text>{refused ? t('Erneut verbinden') : t('Neu anmelden')}</Text></Button>
      <OtherAccounts />
    </View>
  )
}

/** Plugin tabs and the Artifacts tab mount on their first visit and stay mounted (like the inbox on the desktop). */
function useSeenTabs(tab: Tab) {
  const [seen, setSeen] = useState<Tab[]>([])
  useEffect(() => { if ((tab.startsWith('plugin:') || tab === 'artifacts') && !seen.includes(tab)) setSeen((s) => [...s, tab]) }, [tab])
  return seen
}

export default function Home() {
  const car = useCarMode()
  const auth = useStore((s) => s.auth)
  // Another account starts with fresh screens: their loaded lists and filters belong to the one before.
  const account = useStore((s) => s.account)
  const tab = useStore((s) => s.tab)
  const seen = useSeenTabs(tab)
  const hydrated = useStore((s) => s.hydrated)
  const insets = useSafeAreaInsets()
  const updateBanner = useUpdateBannerSpace()
  const create = useCan('cards.create')
  const layout = layoutFor(useWindowDimensions().width)
  // "New chat" on the page's edge (PHONE_EDGE on a phone), 16 above the bottom bar.
  const { pad } = usePage()
  const fabRight = D ? 16 : pad
  if (auth === 'unknown') return <View className="flex-1 bg-background" />
  if (auth === 'unpaired') return <Redirect href={(demoArgHref() ?? '/signin') as Href} />
  // With a cached board the app shows it at once, also while connecting or offline.
  const content = auth === 'ok' || (hydrated && (auth === 'connecting' || auth === 'offline'))
  if (layout === 'desktop' && content) {
    return (
      <View className="flex-1 bg-background">
        <View className="min-h-0 flex-1"><DesktopHome key={account} carBoard={car ? (selected) => <Board selected={selected} /> : undefined} /></View>
        <UpdateBanner bottom={insets.bottom} />
      </View>
    )
  }
  // Desktop without data yet: the connection state alone, centred (no phone header or tab bar).
  if (layout === 'desktop') {
    return (
      <View className="flex-1 bg-background">
        {auth === 'connecting'
          ? <AceWaiting label={t('Verbinde mit deiner Agentbox …')} />
          : <View className="mx-auto w-full max-w-md flex-1"><Offline /></View>}
      </View>
    )
  }
  return (
    <View className="flex-1 bg-background">
      {car ? <CarHeader /> : <Header />}
      <SyncBar />
      <OfflineBanner />
      <NoAiBanner />
      {content ? (
        // Every home tab stays mounted: switching keeps each one's scroll position. A hidden tab is pre-rendered
        // at idle priority and paused (<Activity> in TabPage); its effects (the library loads its data) start
        // when it is first shown. Plugin tabs mount on their first visit.
        <TabArea key={account}>
          <TabPage id="board" hidden={tab !== 'board'}>{!car && layout === 'tablet' ? <TwoColumnBoard /> : <Board />}</TabPage>
          {/* The Chat tab (ADR 0022): its threads open as screens (/thread/<id>), full screen like any chat. */}
          <TabPage id="chat" hidden={tab !== 'chat'}><QuickChat /></TabPage>
          <TabPage id="inbox" hidden={tab !== 'inbox'}><Inbox /></TabPage>
          <TabPage id="library" hidden={tab !== 'library'}><Library /></TabPage>
          {seen.map((id) => <TabPage key={id} id={id} hidden={tab !== id}>{id === 'artifacts' ? <ArtifactsTab /> : <PluginTab tabId={id} layout={layout} />}</TabPage>)}
        </TabArea>
      ) : auth === 'connecting' ? (
        <AceWaiting label={t('Verbinde mit deiner Agentbox …')} />
      ) : <Offline />}
      {!car && content && create && tab === 'board' && (
        <Button size="lg" className="absolute rounded-full" style={[{ right: fabRight, bottom: insets.bottom + BAR_TOP + 16 + updateBanner }, shadow('lg')]} onPress={showNewChat} ref={tourTarget('new-chat')}>
          <Icon as={Plus} tone="primary-foreground" /><Text>{t('Neuer Chat')}</Text>
        </Button>
      )}
      <UpdateBanner />
      {!car && <BottomBar />}
      {content && <Tour />}
    </View>
  )
}
