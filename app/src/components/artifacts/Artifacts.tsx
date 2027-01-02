// The files chats delivered (ADR 0044): the Artifacts tab (all chats) and a chat's own artifacts (the split pane on
// the desktop, a screen on a phone). Search, a "delivered / all files" switch, kind chips with counts, a virtualized
// grid of cards (a list on narrow widths) whose thumbnails load only once a card is on screen, the preview with
// previous/next and a way back to the message the file came from.
import { memo, useCallback, useMemo, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, FlatList, Pressable, TextInput, View, type GestureResponderEvent } from 'react-native'
import { Image } from 'expo-image'
import { ArrowLeft, Copy, Download, Ellipsis, Eye, FileX, Files, LayoutGrid, Maximize2, MessageSquareText, Minimize2, Search, X } from 'lucide-react-native'
import type { Artifact, ArtifactChat, ArtifactKind, FileInfo } from '@shared/types'
import { ARTIFACT_KINDS } from '@shared/types'
import { formatBytes } from '@shared/file-refs'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Segmented } from '@/components/ui/segmented'
import { CARD_RADIUS, CARD_SHELL, CardShell } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty'
import { Notice } from '@/components/ui/notice'
import { HEADER_ICON, TEXT_BUTTON_X, TabBar, glyphEdge, gridColumns, pageFor, usePage } from '@/components/ui/page'
import { BottomSheet, SheetItem, SheetTitle, useAfterSheet } from '@/components/ui/bottom-sheet'
import { Chip } from '@/components/library/parts'
import { FilePreview } from '@/components/files/FilePreview'
import { fileIcon } from '@/components/files/FileChip'
import { useMediaFile } from '@/components/Media'
import { KIND_LABEL, KIND_ONE, useArtifacts, type ArtifactScope } from '@/lib/artifacts'
import { downloadFile } from '@/lib/files'
import { copyText } from '@/lib/clipboard'
import { openMenu } from '@/lib/menu'
import { isWide, showArtifactSource } from '@/lib/nav'
import { toast } from '@/lib/store'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'

// `/` on the desktop focuses the Artifacts tab's search (DesktopHome calls it).
let searchRef: ComponentRef<typeof TextInput> | null = null
export const focusArtifactsSearch = () => searchRef?.focus()

const META = D ? 'text-meta text-muted-foreground' : 'text-xs text-muted-foreground'
const GAP = 8

const ext = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toUpperCase().slice(0, 5) : '' }
const chatLine = (a: Artifact) => (a.chats[0] ? `${a.chats[0].title}${a.chatCount > 1 ? `  +${a.chatCount - 1}` : ''}` : '')
const metaLine = (a: Artifact) => [t(KIND_ONE[a.kind]), a.size != null ? formatBytes(a.size) : null, relTime(a.at)].filter(Boolean).join(' · ')

/** The chat header's button (next to the agents button): the chat's artifact count, hidden at 0. */
export function ArtifactsButton({ count, desktop, onPress }: { count: number; desktop?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('Artefakte')} testID="thread-artifacts" {...({ dataSet: { tip: t('Artefakte') } } as object)}
      className={cn('flex-row items-center gap-1.5 rounded-full border border-border bg-card pl-[9px] pr-2.5 active:bg-accent web:hover:bg-accent', desktop ? 'h-7' : 'h-8')}>
      <Icon as={Files} size={16} />
      <Text className={cn('font-semibold tabular-nums', desktop ? 'text-xs' : 'text-dense')}>{count}</Text>
    </Pressable>
  )
}

/** An image's thumbnail, fetched when the card mounts (the list is virtualized: only cards on screen do). */
function Thumb({ file, size }: { file: FileInfo; size?: number }) {
  const { uri, error } = useMediaFile(file.url)
  if (error) return <TypeTile a={null} name={file.name} small={!!size} />
  if (!uri) return <View className="flex-1 items-center justify-center bg-muted"><ActivityIndicator size="small" /></View>
  return <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" recyclingKey={file.url} transition={120} accessibilityIgnoresInvertColors />
}

/** A file without a thumbnail: its type icon and extension on the muted surface. */
function TypeTile({ a, name, small }: { a: Artifact | null; name: string; small?: boolean }) {
  const missing = a?.status === 'missing'
  return (
    <View className="flex-1 items-center justify-center gap-1 bg-muted">
      <Icon as={missing ? FileX : fileIcon(name)} size={small ? 18 : 28} tone="muted-foreground" />
      {!small && <Text className="text-meta font-semibold tracking-wide text-muted-foreground">{missing ? t('Nicht mehr da') : ext(name)}</Text>}
    </View>
  )
}

function Visual({ a, small }: { a: Artifact; small?: boolean }) {
  return a.kind === 'image' && a.file ? <Thumb file={a.file} size={small ? 40 : undefined} /> : <TypeTile a={a} name={a.name} small={small} />
}

type CardProps = { a: Artifact; grid: boolean; showChat: boolean; onOpen: (a: Artifact) => void; onMenu: (a: Artifact, e: GestureResponderEvent) => void; onChat: (a: Artifact, c: ArtifactChat) => void }

/** One artifact as a board card: thumbnail or type tile, name, kind · size · time and the chat it came from. */
const ArtifactCard = memo(function ArtifactCard({ a, grid, showChat, onOpen, onMenu, onChat }: CardProps) {
  const missing = a.status === 'missing'
  const chat = a.chats[0]
  const menu = (
    <Pressable onPress={(e) => onMenu(a, e)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('Aktionen')} testID="artifact-menu"
      className={cn('items-center justify-center rounded-md web:hover:bg-accent', D ? 'h-6 w-6' : 'h-8 w-8')}>
      <Icon as={Ellipsis} size={16} tone="muted-foreground" />
    </Pressable>
  )
  const chatRow = showChat && chat && (
    <Pressable onPress={() => onChat(a, chat)} accessibilityRole="link" accessibilityLabel={t('Im Chat öffnen')} className="min-w-0 flex-row items-center gap-1 self-start" testID="artifact-chat">
      <Icon as={MessageSquareText} size={D ? 12 : 13} tone="muted-foreground" />
      <Text className={cn(META, 'shrink web:hover:underline')} numberOfLines={1}>{chatLine(a)}</Text>
      {chat.archived && <Text className={cn(META, 'italic')}>{t('archiviert')}</Text>}
    </Pressable>
  )
  if (!grid) {
    return (
      <CardShell testID="artifact-card" accessibilityLabel={a.name} onPress={() => onOpen(a)} className="flex-row items-center gap-3">
        <View className="h-10 w-10 overflow-hidden rounded-md border border-border/60"><Visual a={a} small /></View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className={cn('font-medium', D ? 'text-sm' : 'text-touch', missing && 'text-muted-foreground line-through')} numberOfLines={1}>{a.name}</Text>
          <Text className={META} numberOfLines={1}>{missing ? `${t(KIND_ONE[a.kind])} · ${t('Datei nicht mehr vorhanden')}` : metaLine(a)}</Text>
          {chatRow}
        </View>
        {menu}
      </CardShell>
    )
  }
  return (
    <View {...({ dataSet: { hkCard: '' } } as object)} className={cn(CARD_RADIUS, 'grow')}>
      <CardShell testID="artifact-card" accessibilityLabel={a.name} onPress={() => onOpen(a)} className="grow gap-2 px-2 pt-2">
        <View className="overflow-hidden rounded-md border border-border/60" style={{ aspectRatio: 16 / 10 }}><Visual a={a} /></View>
        <View className="flex-row items-start gap-1 px-1">
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className={cn('text-sm font-medium', missing && 'text-muted-foreground line-through')} numberOfLines={1}>{a.name}</Text>
            <Text className={META} numberOfLines={1}>{missing ? t('Datei nicht mehr vorhanden') : metaLine(a)}</Text>
            {chatRow}
          </View>
          {menu}
        </View>
      </CardShell>
    </View>
  )
})

function Skeletons({ cols }: { cols: number }) {
  return (
    <View className="flex-row flex-wrap" style={{ margin: -GAP / 2 }}>
      {Array.from({ length: cols > 1 ? cols * 2 : 5 }, (_, i) => (
        <View key={i} style={{ width: `${100 / cols}%`, padding: GAP / 2 }}>
          <View className={cn(CARD_SHELL, 'gap-2', cols > 1 ? 'px-2 pt-2' : 'flex-row items-center')}>
            <View className={cn('rounded-md bg-accent', cols > 1 ? 'w-full' : 'h-10 w-10')} style={cols > 1 ? { aspectRatio: 16 / 10 } : undefined} />
            <View className="flex-1 gap-1.5 px-1"><View className="h-3 w-2/3 rounded-sm bg-accent" /><View className="h-2.5 w-1/2 rounded-sm bg-accent/70" /></View>
          </View>
        </View>
      ))}
    </View>
  )
}

export type ArtifactsViewProps = {
  /** A chat's own artifacts; without it, all chats' (the tab). */
  session?: string
  /** In the desktop's split pane: own header with back, widen and "all artifacts". */
  embedded?: boolean
  wide?: boolean
  title?: string
  onBack?: () => void
  onWide?: (wide: boolean) => void
  onAll?: () => void
  /** Where "open in chat" goes; default: the chat, scrolled to the message (lib/nav.ts). */
  onSource?: (chat: ArtifactChat) => void
}

/** The shared view: the tab renders it for all chats, the chat pane and the phone screen for one. */
export function ArtifactsView({ session, embedded, wide, title, onBack, onWide, onAll, onSource }: ArtifactsViewProps) {
  const page = usePage()
  const [width, setWidth] = useState(0)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<ArtifactKind | null>(null)
  const [scope, setScope] = useState<ArtifactScope>('delivered')
  const [preview, setPreview] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Artifact | null>(null)
  const { afterSheet, onDismiss } = useAfterSheet()
  const data = useArtifacts({ session, q, kind, scope })
  const list = useRef<FlatList<Artifact>>(null)

  // The grid's columns follow the width the view has (the pane is narrower than the tab).
  const own = width ? pageFor(width) : page
  // A tablet on its side: three, or two previews would fill the screen.
  const cols = !D && own.size === 'medium' && own.width >= 960 ? 3 : gridColumns(own)
  const grid = cols > 1
  const pad = own.pad
  const desktop = isWide()

  const previewable = useMemo(() => data.items.filter((a) => a.file), [data.items])
  const at = preview ? previewable.findIndex((a) => a.id === preview) : -1
  const current = at >= 0 ? previewable[at] : null

  const source = useCallback((c: ArtifactChat) => {
    setPreview(null)
    if (onSource) onSource(c)
    else showArtifactSource(c.id, c.msgId)
  }, [onSource])
  const open = useCallback((a: Artifact) => {
    if (a.file) setPreview(a.id)
    else if (a.chats[0]) source(a.chats[0])
  }, [source])
  const download = async (a: Artifact) => {
    if (!a.file) return
    try { await downloadFile(a.file) } catch (e) { toast(t('Download fehlgeschlagen'), 'error', null, e instanceof Error ? e.message : String(e)) }
  }
  const act = (a: Artifact, id: string) => {
    if (id === 'preview') open(a)
    else if (id === 'source' && a.chats[0]) source(a.chats[0])
    else if (id === 'download') download(a)
    else if (id === 'copy') copyText(a.path)
  }
  const onMenu = useCallback((a: Artifact, e: GestureResponderEvent) => {
    if (!desktop) { setSheet(a); return }
    const { pageX: x, pageY: y } = e.nativeEvent
    openMenu([
      { id: 'preview', text: t('Vorschau'), enabled: !!a.file },
      { id: 'source', text: t('Im Chat öffnen'), enabled: !!a.chats[0] },
      { id: 'download', text: t('Herunterladen'), enabled: !!a.file },
      '-',
      { id: 'copy', text: t('Pfad kopieren') },
    ], { x, y, align: 'right' }, (id) => act(a, id))
  }, [desktop, open, source])
  const onChat = useCallback((_a: Artifact, c: ArtifactChat) => source(c), [source])

  const filtered = !!q.trim() || !!kind
  const kinds = ARTIFACT_KINDS.filter((k) => (data.counts[k] || 0) > 0 || k === kind)
  const reset = () => { setQ(''); setKind(null) }

  const search = (
    <View className={cn('justify-center', grid ? 'w-72 max-w-full' : 'flex-1')}>
      <View className="pointer-events-none absolute left-2.5 z-10"><Icon as={Search} size={14} tone="muted-foreground" /></View>
      <Input
        ref={session ? undefined : (r) => { searchRef = r }}
        testID="artifacts-search"
        value={q}
        onChangeText={setQ}
        placeholder={session ? t('In diesem Chat suchen …') : t('Artefakte suchen …')}
        className={cn('min-w-0 flex-1 pl-8', D && 'h-7 min-h-7 text-xs', q ? 'pr-8' : desktop && D && !session ? 'pr-9' : '')}
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel={t('Artefakte suchen')}
      />
      {q ? (
        <Pressable accessibilityRole="button" onPress={() => setQ('')} hitSlop={8} className="absolute right-2" accessibilityLabel={t('Suche leeren')}><Icon as={X} size={14} tone="muted-foreground" /></Pressable>
      ) : desktop && D && !session ? <Kbd className="absolute right-1.5">/</Kbd> : null}
    </View>
  )
  const scopes = (
    <Segmented value={scope} onChange={setScope} grow={!grid} options={[
      { id: 'delivered', label: t('Geliefert'), testID: 'artifacts-scope-delivered' },
      { id: 'all', label: t('Alle Dateien'), testID: 'artifacts-scope-all' },
    ]} />
  )
  const chips = kinds.length > 1 || kind ? (
    <View className="flex-row flex-wrap gap-1.5" testID="artifacts-kinds">
      <Chip on={!kind} label={t(KIND_LABEL.all)} count={data.counts.all} onPress={() => setKind(null)} testID="artifacts-kind-all" />
      {kinds.map((k) => <Chip key={k} on={kind === k} label={t(KIND_LABEL[k])} count={data.counts[k] || 0} onPress={() => setKind(kind === k ? null : k)} testID={`artifacts-kind-${k}`} />)}
    </View>
  ) : null

  const header = embedded && (
    // Touch: the back glyph and the text of "Alle Artefakte" on the page edge (like the content below).
    <View className={cn('flex-row items-center gap-1 border-b border-border py-2', D && 'px-2')} style={D ? undefined : { paddingLeft: glyphEdge(pad), paddingRight: onAll && !onWide ? pad - TEXT_BUTTON_X : glyphEdge(pad) }}>
      {onBack && <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} style={D ? undefined : HEADER_ICON} onPress={onBack} accessibilityLabel={t('Zurück')} testID="artifacts-back"><Icon as={ArrowLeft} size={D ? 16 : 20} /></Button>}
      <View className="min-w-0 flex-1 px-1">
        <Text className={cn('font-semibold', D ? 'text-sm' : 'text-touch')} numberOfLines={1}>{t('Artefakte')}</Text>
        {!!title && <Text className="text-meta text-muted-foreground" numberOfLines={1}>{title}</Text>}
      </View>
      {onAll && <Button variant="ghost" size="sm" style={D ? undefined : { paddingHorizontal: TEXT_BUTTON_X }} onPress={onAll} testID="artifacts-all"><Icon as={LayoutGrid} size={14} /><Text>{t('Alle Artefakte')}</Text></Button>}
      {onWide && (
        <Button variant="ghost" size="icon-sm" onPress={() => onWide(!wide)} accessibilityLabel={wide ? t('Verkleinern') : t('Übersicht')} testID="artifacts-wide" {...({ dataSet: { tip: wide ? t('Verkleinern') : t('Übersicht') } } as object)}>
          <Icon as={wide ? Minimize2 : Maximize2} size={16} />
        </Button>
      )}
    </View>
  )
  const toolbar = (
    <TabBar>
      {grid ? (
        <View className="flex-row flex-wrap items-center gap-2">{search}{scopes}</View>
      ) : (
        <><View className="flex-row">{search}</View><View className="flex-row">{scopes}</View></>
      )}
      {chips}
    </TabBar>
  )

  let empty = null
  if (data.loading && !data.items.length) empty = <Skeletons cols={cols} />
  else if (data.error && !data.items.length) {
    empty = (
      <EmptyState title={t('Artefakte nicht erreichbar')} text={data.error} testID="artifacts-error">
        <Button size="sm" variant="outline" onPress={() => data.reload()}><Text>{t('Erneut versuchen')}</Text></Button>
      </EmptyState>
    )
  } else if (!data.items.length) {
    empty = filtered ? (
      <EmptyState icon={Search} title={t('Nichts gefunden')} text={t('Keine Datei passt zu Suche und Filter.')} testID="artifacts-empty">
        <Button size="sm" variant="outline" onPress={reset}><Text>{t('Filter zurücksetzen')}</Text></Button>
      </EmptyState>
    ) : (
      <EmptyState icon={Files} title={session ? t('In diesem Chat noch keine Artefakte') : t('Noch keine Artefakte')}
        text={scope === 'delivered' ? t('Bilder, Seiten, PDFs und Tabellen, die Ace in einem Chat liefert, erscheinen hier.') : t('Dateien, die Chats nennen oder schreiben, erscheinen hier.')} testID="artifacts-empty">
        {scope === 'delivered' && <Button size="sm" variant="outline" onPress={() => setScope('all')}><Text>{t('Alle Dateien zeigen')}</Text></Button>}
      </EmptyState>
    )
  }

  const building = data.index?.state === 'building'
  const notice = building ? (
    <Notice icon={Files} title={t('Index wird aufgebaut')} testID="artifacts-building" className="mb-3">
      <Text className="text-xs text-muted-foreground">{data.index && data.index.total > 0 ? t('{n} von {total} Nachrichten gelesen; die Liste füllt sich.', { n: data.index.scanned.toLocaleString(), total: data.index.total.toLocaleString() }) : t('Die Liste füllt sich.')}</Text>
    </Notice>
  ) : null

  const renderItem = useCallback(({ item }: { item: Artifact }) => (
    <View style={{ width: `${100 / cols}%`, padding: GAP / 2 }}>
      <ArtifactCard a={item} grid={grid} showChat={!session} onOpen={open} onMenu={onMenu} onChat={onChat} />
    </View>
  ), [cols, grid, session, open, onMenu, onChat])

  return (
    <View className="min-w-0 flex-1 bg-background" testID={session ? 'chat-artifacts' : 'artifacts'} onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w > 0 && w !== width) setWidth(w) }}>
      {header}
      {toolbar}
      {empty ? (
        <View className="flex-1" style={{ paddingHorizontal: pad, paddingTop: 16 }}>{notice}{empty}</View>
      ) : (
        <FlatList
          ref={list}
          key={cols}
          data={data.items}
          numColumns={cols}
          keyExtractor={(a) => a.id}
          renderItem={renderItem}
          ListHeaderComponent={notice ? <View style={{ padding: GAP / 2 }}>{notice}</View> : undefined}
          ListFooterComponent={data.loadingMore ? <View className="items-center py-4"><ActivityIndicator size="small" /></View> : undefined}
          onEndReached={() => data.more()}
          onEndReachedThreshold={0.6}
          initialNumToRender={grid ? cols * 4 : 12}
          windowSize={7}
          removeClippedSubviews
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: pad - GAP / 2, paddingTop: 16 - GAP / 2, paddingBottom: desktop ? 40 : 112 }}
          testID="artifacts-list"
        />
      )}
      <FilePreview
        file={current?.file ?? null}
        onClose={() => setPreview(null)}
        nav={current ? { index: at, total: previewable.length, onPrev: () => setPreview(previewable[at - 1]?.id ?? preview), onNext: () => setPreview(previewable[at + 1]?.id ?? preview) } : undefined}
        onSource={current?.chats[0] ? () => source(current.chats[0]) : undefined}
      />
      <BottomSheet open={!!sheet} onClose={() => setSheet(null)} onDismiss={onDismiss}>
        {sheet && (
          <View testID="artifact-sheet">
            <SheetTitle>{sheet.name}</SheetTitle>
            {sheet.file && <SheetItem icon={Eye} label={t('Vorschau')} onPress={() => { const a = sheet; setSheet(null); afterSheet(() => open(a)) }} />}
            {sheet.chats[0] && <SheetItem icon={MessageSquareText} label={t('Im Chat öffnen')} hint={sheet.chats[0].title} onPress={() => { const c = sheet.chats[0]; setSheet(null); source(c) }} />}
            {sheet.file && <SheetItem icon={Download} label={t('Herunterladen')} onPress={() => { const a = sheet; setSheet(null); afterSheet(() => download(a)) }} />}
            <SheetItem icon={Copy} label={t('Pfad kopieren')} hint={sheet.path} onPress={() => { copyText(sheet.path); setSheet(null) }} />
          </View>
        )}
      </BottomSheet>
    </View>
  )
}

function ArtifactsRoot() {
  return <ArtifactsView />
}
/** Memo'd: a tab's root stays put while another tab is shown (docs/performance.md). */
export const ArtifactsTab = memo(ArtifactsRoot)
