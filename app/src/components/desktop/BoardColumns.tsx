// The board as columns side by side: all four on the desktop (scrolling sideways when the tab is too narrow
// for them), two at a time (with snap scrolling) on a tablet. Cards can be dragged between columns and have
// a right-click menu (web / desktop); the keyboard selection is drawn as a ring. On hover a card offers
// "Archive" (ADR 0028), Done's header "Archive all"; the toolbar has the filters for snoozed and archived cards.
import { memo, useRef, type ComponentRef } from 'react'
import { FlatList, ScrollView, View } from 'react-native'
import { COLUMNS, type Column, type Session } from '@shared/types'
import { Text } from '@/components/ui/text'
import { SessionCard } from '@/components/SessionCard'
import { SetupCards } from '@/components/setup/SetupCards'
import { CARD_RADIUS } from '@/components/ui/card'
import { EmptyBox } from '@/components/ui/empty'
import { PAGE_GAP, TabBar, boardColumnWidth, usePage } from '@/components/ui/page'
import { Icon } from '@/components/ui/icon'
import { Archive, ArchiveRestore, LayoutGrid } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { LoadMoreFooter, onColumnScroll } from '@/components/LoadMore'
import { COLUMN_COLOR } from '@/components/status'
import { EmptyBoard, useBoardEmpty } from '@/components/board/EmptyBoard'
import { carOffline, archiveCard, setColumn, prefetchThread, useStore } from '@/lib/store'
import { LabelFilterBar, ProjectSwitcher } from '@/components/places/Places'
import { useCardDrag, useColumnDrop } from '@/lib/web-input'
import { openMenu } from '@/lib/menu'
import { showThread } from '@/lib/nav'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { copyText } from '@/lib/clipboard'
import { SnoozedFilter, onSnoozeItem, snoozeItems } from '@/components/snooze/Snooze'
import { ArchiveAllButton, ArchivedFilter, openItemActions } from '@/components/archive/Archive'
import { archivable } from '@/lib/board'
import { useSetupCards } from '@/lib/box-setup'
import { shadow } from '@/lib/shadow'
import { canChangeCard, severalPeople, useCardRights } from '@/lib/me'
import { openCardPeople } from '@/components/people/CardPeople'
import { isWebDesktop as D } from '@/lib/web-input'

export function cardMenu(s: Session, at: { x: number; y: number }) {
  const change = canChangeCard(s)
  openMenu([
    { id: 'open', text: t('Öffnen') },
    ...(severalPeople() ? [{ id: 'people', text: t('Zuständig und Verlauf') }] : []),
    '-',
    ...(change ? [
      ...COLUMNS.map((c) => ({ id: `col:${c.id}`, text: `${t('Verschieben nach')} ${c.label}`, enabled: !carOffline() && s.column !== c.id })),
      { id: 'col:auto', text: t('Spalte automatisch'), enabled: !carOffline() && !!s.override },
      '-' as const,
      ...snoozeItems(s),
      '-' as const,
    ] : []),
    ...(s.draft || !change ? [] : [{ id: 'archive', text: s.archivedAt ? t('Wiederherstellen') : t('Archivieren') }, '-' as const]),
    { id: 'copy-title', text: t('Titel kopieren') },
    { id: 'copy-id', text: t('Session-ID kopieren') },
  ], at, (id) => {
    if (onSnoozeItem(s, id)) return
    if (id === 'open') showThread(s.id)
    else if (id === 'people') openCardPeople(s.id)
    else if (id.startsWith('col:')) setColumn(s.id, id.slice(4) as Column | 'auto')
    else if (id === 'archive') archiveCard(s.id, !s.archivedAt)
    else if (id === 'copy-title') copyText(s.title || '')
    else if (id === 'copy-id') copyText(s.id)
  })
}

const Card = memo(function Card({ s, selected, open }: { s: Session; selected: boolean; open: boolean }) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const { change } = useCardRights(s)
  useCardDrag(ref, s.id, (at) => cardMenu(s, at), undefined, change)
  return (
    // Selected / open / focus rings are outlines drawn inside the card itself (CSS for data-hk-card in
    // PlatformShell.web.tsx): the column's scroll area clips anything outside, which cut off the top
    // card's ring; on this wrapper they would sit under the card's background.
    <View ref={ref} {...({ dataSet: { hkCard: selected ? 'selected' : open ? 'open' : '', hkRow: '' } } as object)} className={CARD_RADIUS}>
      <SessionCard s={s} onPress={() => showThread(s.id)} onLongPress={() => (D ? prefetchThread(s.id) : openItemActions(s))} />
      {D && !s.draft && change && <CardAction s={s} />}
    </View>
  )
})

/**
 * Desktop: "Archive" on hover or focus, like a Chat-tab row (CSS in PlatformShell.web.tsx); "Restore" always while
 * archived. Over the card's meta line, bottom right, so the title stays clickable.
 */
function CardAction({ s }: { s: Session }) {
  const archived = !!s.archivedAt
  return (
    <View {...({ dataSet: { hkRowAction: archived ? 'on' : '' } } as object)} className="absolute bottom-1.5 right-1.5 z-10 flex-row rounded-md border border-border bg-popover" style={shadow('sm')}>
      <Button variant="ghost" size="sm" onPress={() => archiveCard(s.id, !archived)} testID={archived ? `restore-${s.id}` : `archive-${s.id}`} accessibilityLabel={archived ? t('Wiederherstellen') : t('Archivieren')}>
        <Icon as={archived ? ArchiveRestore : Archive} size={14} tone="muted-foreground" />
        <Text>{archived ? t('Wiederherstellen') : t('Archivieren')}</Text>
      </Button>
    </View>
  )
}

const BoardColumn = memo(function BoardColumn({ col, list, width, selected, openId }: { col: Column; list: Session[]; width: number | undefined; selected: number; openId: string | null }) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const over = useColumnDrop(ref, (id) => setColumn(id, col))
  const meta = COLUMNS.find((c) => c.id === col)!
  const shown = col === 'done' ? archivable(list) : null
  const open = useSetupCards()
  const setup = col === 'new' ? open : []
  return (
    // Fixed width when the columns scroll sideways (tablet); flex-1 would shrink them to nothing there.
    // The web board's column: a quiet tray (muted/40, hairline border), header text 12.5 px.
    <View ref={ref} testID={`board-column-${col}`} className={cn('rounded-xl border border-border/60 bg-muted/40 web:transition-colors', !width && 'flex-1', over && 'border-primary/40 bg-primary/5')} style={width ? { width } : undefined}>
      <View className={cn('flex-row items-center gap-2 px-3', D ? 'h-9 pt-0.5' : 'h-10')}>
        <View className={cn('h-2 w-2 rounded-full', COLUMN_COLOR[col])} />
        <Text className={cn('font-medium text-foreground/90', D ? 'text-label' : 'text-dense')}>{meta.label}</Text>
        <Text className={cn('font-medium tabular-nums text-muted-foreground', D ? 'text-label' : 'text-dense')}>{shown ? shown.length : setup.length + list.filter((s) => !s.archivedAt).length}</Text>
        {shown && <ArchiveAllButton cards={shown} className="-mr-1.5 ml-auto min-w-0 shrink" />}
      </View>
      <FlatList
        data={list}
        keyExtractor={(s) => s.id}
        contentContainerClassName="gap-2 px-2 pb-2"
        renderItem={({ item, index }) => <Card s={item} selected={index === selected} open={item.id === openId} />}
        ListHeaderComponent={setup.length ? <SetupCards ids={setup} /> : undefined}
        ListEmptyComponent={setup.length ? undefined : <EmptyBox textClassName="text-muted-foreground">{t('Keine Karten')}</EmptyBox>}
        ListFooterComponent={LoadMoreFooter}
        onScroll={onColumnScroll}
        scrollEventThrottle={100}
        removeClippedSubviews={false}
        // Cards within ~2 screens above and below (default 10): fewer to lay out when the board is shown again.
        windowSize={5}
      />
    </View>
  )
})

/**
 * The board's toolbar (desktop, tablet): the project switcher and label filter (ADR 0038), the filters for snoozed
 * (ADR 0026) and archived cards (ADR 0028).
 */
function BoardBarRoot({ snoozed, archived }: { snoozed: number; archived: number }) {
  const places = useStore((s) => !!s.places)
  return (
    <TabBar className="flex-row items-center">
      {places ? <ProjectSwitcher wide /> : <><Icon as={LayoutGrid} size={16} tone="muted-foreground" /><Text className="text-dense font-semibold">{t('Board')}</Text></>}
      <View className="min-w-0 flex-1"><LabelFilterBar inset={false} /></View>
      <SnoozedFilter count={snoozed} />
      <ArchivedFilter count={archived} />
    </TabBar>
  )
}

/**
 * `visible` 4 (desktop): the columns share the tab's width while each gets BOARD_COLUMN_MIN, else they keep
 * that width and scroll sideways (a narrow window, a wide chat pane). 2 (tablet): two per screen, with snap.
 */
function BoardColumnsRoot({ lists, visible, selection, openId }: { lists: Record<Column, Session[]>; visible: 2 | 4; selection: { col: number; idx: number } | null; openId: string | null }) {
  const page = usePage()
  const empty = useBoardEmpty()
  const width = boardColumnWidth(page, COLUMNS.length, visible === 2 ? 2 : undefined)
  const cols = COLUMNS.map((c, i) => (
    <BoardColumn key={c.id} col={c.id} list={lists[c.id]} width={width} selected={selection?.col === i ? selection.idx : -1} openId={openId} />
  ))
  const pad = { padding: page.pad, gap: PAGE_GAP }
  if (empty) return <EmptyBoard />
  if (!width) return <View className="flex-1 flex-row" style={pad} testID="board-columns">{cols}</View>
  return (
    <ScrollView testID="board-columns" horizontal snapToInterval={visible === 2 ? width + PAGE_GAP : undefined} decelerationRate="fast" showsHorizontalScrollIndicator={D} contentContainerClassName="flex-grow" contentContainerStyle={pad}>
      {cols}
    </ScrollView>
  )
}
/** Memo'd: a tab's root stays put while another tab is shown (docs/performance.md). */
export const BoardBar = memo(BoardBarRoot)
/** Memo'd: a tab's root stays put while another tab is shown (docs/performance.md). */
export const BoardColumns = memo(BoardColumnsRoot)
