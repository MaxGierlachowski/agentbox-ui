// The Skills & MCPs tab: every skill and MCP server of Hermes (all profiles), Claude Code and Codex,
// and the targets plugins add (e.g. the Claude accounts of an agent runner), one card per item with the targets it is on and whether
// its copies agree. Like Claude's settings for skills and connectors: a segmented control, search,
// filter chips, a card grid (a list on phones), a detail sheet and dialogs to add, edit and sync.
import { memo, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, TextInput, View } from 'react-native'
import { AlertTriangle, Download, FilePlus2, Folder, Globe, Link2, Lock, Plug, Plus, RefreshCw, Search, SquareTerminal, X } from 'lucide-react-native'
import type { LibraryTarget, McpRow, SkillRow } from '@shared/library'
import { matchesQuery } from '@shared/library'
import { Text } from '@/components/ui/text'
import { Button, BUTTON_ICON } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/segmented'
import { CARD_RADIUS, CardShell } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty'
import { TabBar, gridColumns, usePage } from '@/components/ui/page'
import { Notice } from '@/components/ui/notice'
import { SectionLabel } from '@/components/ui/section-label'
import { StatusDot } from '@/components/status'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { type Connection, type Target } from '@/lib/finder'
import { useStore } from '@/lib/store'
import { getLibrary, loadLibrary, setEnabledAll, setLibrary, useLibrary, type Dialog } from '@/lib/library'
import { openMenu } from '@/lib/menu'
import { isWebDesktop as D } from '@/lib/web-input'
import { shadow } from '@/lib/shadow'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { Chip, SkeletonCard, TargetBadges, isOn, itemTone, useWide } from './parts'
import { Detail } from './Detail'
import { SkillEditor } from './SkillEditor'
import { McpForm } from './McpForm'
import { SyncDialog } from './SyncDialog'
import { ImportDialog } from './ImportDialog'
import { FinderDialog } from './Finder'
import { STATE, StateMark } from './finder-parts'
import { PrivateConnections } from './PrivateConnections'

type Row = SkillRow | McpRow

// `/` on the desktop focuses the search of this tab (DesktopHome calls it).
let searchRef: ComponentRef<typeof TextInput> | null = null
export const focusLibrarySearch = () => searchRef?.focus()

const presentIn = (r: Row) => Object.entries(r.status).filter(([, s]) => s !== 'missing').map(([id]) => id)
// Meta lines like a board card's (11 px with a mouse, 12 on touch screens).
const META = D ? 'text-meta text-muted-foreground' : 'text-xs text-muted-foreground'
const ICON = D ? 12 : 13

/** One item as a board card: status dot, name, its one switch, the description, target chips and meta. `connection`: the box
 *  looks after this server, so its own search shows it and the switch is the box's. */
function ItemCard({ row, targets, grid, connection, onSwitch }: { row: Row; targets: LibraryTarget[]; grid: boolean; connection?: Connection; onSwitch: (c: Connection, on: boolean) => void }) {
  const on = connection ? connection.targets.length > 0 : isOn(row)
  const title = connection?.name ?? row.name
  const program = row.kind === 'mcp' && row.transport === 'stdio'
  const linked = row.kind === 'skill' && Object.values(row.copies).some((c) => c.linked)
  return (
    // `grow`, not `h-full`: the native layout engine takes 100 % of a wrapping row's cell as the row's whole height.
    // data-hk-card: the board card's hover shadow and focus ring (PlatformShell.web.tsx).
    <View {...({ dataSet: { hkCard: '' } } as object)} className={cn(CARD_RADIUS, grid && 'grow')}>
      <CardShell
        testID="library-card"
        accessibilityLabel={title}
        onPress={() => setLibrary(connection ? { dialog: { kind: 'find', what: 'mcps', start: { at: 'entry', id: connection.id, name: title } } } : { open: { kind: row.kind, name: row.name } })}
        className={cn('gap-2', grid && 'grow')}
      >
        <View className={cn('flex-row items-start', D ? 'gap-2' : 'gap-2.5')}>
          <StatusDot tone={connection ? STATE[connection.state].tone : itemTone(row)} className={D ? 'mt-[5px]' : 'mt-1.5'} testID={row.outOfSync ? 'drift-dot' : undefined} label={row.outOfSync ? t('Nicht synchron') : undefined} />
          <Text className={cn('min-w-0 flex-1 font-medium', D ? 'text-dense leading-[18px]' : 'text-touch leading-snug')} numberOfLines={1}>{title}</Text>
          {/* One switch for all its targets; per target in the details. Built-in servers have none (ADR 0031). */}
          {row.kind === 'mcp' && row.builtin ? (
            <View testID="builtin-badge" className="flex-row items-center gap-1 rounded-full bg-muted px-2 py-0.5 dark:bg-accent" {...({ dataSet: { tip: t('In jedem Profil immer an') } } as object)}>
              <Icon as={Lock} size={ICON - 1} tone="muted-foreground" /><Text className={META}>{t('Eingebaut')}</Text>
            </View>
          ) : (
            <View onStartShouldSetResponder={() => true}>
              <Switch value={on} onValueChange={(v) => (connection ? onSwitch(connection, v) : setEnabledAll({ kind: row.kind, name: row.name }, presentIn(row), v))} accessibilityLabel={`${title} ${on ? t('ausschalten') : t('einschalten')}`} />
            </View>
          )}
        </View>
        <Text className={cn('text-muted-foreground', D ? 'text-xs leading-4' : 'text-dense')} numberOfLines={2}>
          {row.kind === 'skill' ? row.description || t('Keine Beschreibung') : connection ? (connection.summary === title ? t('Von dir hinzugefügt') : connection.summary) : program ? t('Ein Programm, das deine Agents starten') : t('Ein Dienst im Netz')}
        </Text>
        <View className={cn('flex-row items-center gap-2', grid && 'mt-auto')}>
          <View className="min-w-0 flex-1"><TargetBadges targets={targets} status={row.status} max={grid ? 4 : 3} /></View>
          {connection ? <StateMark state={connection.state} /> : row.kind === 'mcp' ? (
            <View className="flex-row items-center gap-1"><Icon as={program ? SquareTerminal : Globe} size={ICON} tone="muted-foreground" /><Text className={META}>{program ? t('Programm') : t('Online@@finder')}</Text></View>
          ) : !!row.category && (
            <View className="shrink flex-row items-center gap-1"><Icon as={Folder} size={ICON} tone="muted-foreground" /><Text className={cn(META, 'shrink')} numberOfLines={1}>{row.category}</Text></View>
          )}
          {linked && <View className="flex-row items-center gap-0.5" {...({ dataSet: { tip: t('verlinkt') } } as object)}><Icon as={Link2} size={ICON} tone="muted-foreground" /><Text className={META}>{t('verlinkt')}</Text></View>}
        </View>
      </CardShell>
    </View>
  )
}

/** Nothing to show: the tab's empty state (centred dashed box) with a title, a line and an action. */
function Empty({ title, text, action }: { title: string; text: string; action?: { label: string; onPress: () => void } }) {
  return (
    <EmptyState title={title} text={text} testID="library-empty">
      {action && <Button size="sm" variant="outline" onPress={action.onPress}><Text>{action.label}</Text></Button>}
    </EmptyState>
  )
}

type Add = { id: string; dialog: Dialog; label: string; icon: typeof Plug }
const WRITE: Add = { id: 'new-skill', dialog: { kind: 'new-skill' }, label: 'Neuer Skill', icon: FilePlus2 }
const IMPORT: Add = { id: 'import-skill', dialog: { kind: 'import-skill' }, label: 'Skill importieren', icon: Download }
const ADD: Add[] = [WRITE, IMPORT, { id: 'add-mcp', dialog: { kind: 'add-mcp' }, label: 'MCP-Server hinzufügen', icon: Plug }]
/** On a box everything from elsewhere goes through its search, which shows the source and asks first. */
const ADD_ON_BOX: Add[] = [
  { id: 'find-app', dialog: { kind: 'find', what: 'mcps' }, label: 'App oder Dienst verbinden', icon: Plug },
  { id: 'find-skill', dialog: { kind: 'find', what: 'skills' }, label: 'Skill finden', icon: Search },
  WRITE, IMPORT,
]
const openDialog = (dialog: Dialog) => setLibrary({ dialog })

function LibraryRoot() {
  const inv = useLibrary((s) => s.inv)
  const loading = useLibrary((s) => s.loading)
  const error = useLibrary((s) => s.error)
  const segment = useLibrary((s) => s.segment)
  const q = useLibrary((s) => s.q)
  const target = useLibrary((s) => s.target)
  const drift = useLibrary((s) => s.drift)
  const enabled = useLibrary((s) => s.enabled)
  const wide = useWide()
  const page = usePage()
  const [addSheet, setAddSheet] = useState(false)
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const adds = onBox ? ADD_ON_BOX : ADD
  // Without a box (or on one from before this) there are none, and every server is shown as its config says.
  const { data: connections, reload } = useBox<Connection[]>('toolkit/connections', undefined, 30_000)
  const everybody = useBox<{ id: Target }[]>('toolkit/targets')
  const onSwitch = async (c: Connection, on: boolean) => {
    if (await tryBox(boxPost('toolkit/setTargets', { id: c.id, targets: on ? everybody.data?.map((x) => x.id) ?? [] : [] }))) { reload(); loadLibrary(true) }
  }
  const connectionOf = (r: Row) => (r.kind === 'mcp' ? connections?.find((c) => c.id === `mcp.${r.name}`) : undefined)
  const firstApp = onBox ? ADD_ON_BOX[0] : ADD[2]
  const addRef = useRef<ComponentRef<typeof View>>(null)
  const search = useRef<ComponentRef<typeof TextInput>>(null)
  useEffect(() => { searchRef = search.current; return () => { searchRef = null } })
  useEffect(() => { if (!getLibrary().inv) loadLibrary() }, [])

  const all: Row[] = inv ? (segment === 'skills' ? inv.skills : inv.mcps) : []
  const rows = useMemo(() => all.filter((r) => matchesQuery(r, q)
    && (!target || (r.status[target] && r.status[target] !== 'missing'))
    && (!drift || r.outOfSync)
    && (enabled === 'all' || (enabled === 'on') === isOn(r))), [all, q, target, drift, enabled])
  const driftCount = all.filter((r) => r.outOfSync).length
  // A box switches its agents on itself: one that is off is not in use, and nothing to look at.
  const targets = (inv?.targets ?? []).filter((tg) => !onBox || tg.enabled)
  const filtered = !!(q || target || drift || enabled !== 'all')
  // A card grid from medium on (columns by the tab's width), the phone's list when compact.
  const grid = page.size !== 'compact'
  const cols = gridColumns(page)

  const add = () => {
    if (!wide) { setAddSheet(true); return }
    addRef.current?.measure?.((_x: number, _y: number, w: number, h: number, px: number, py: number) => {
      openMenu(adds.map((a) => ({ id: a.id, text: t(a.label) })), { x: px + w, y: py + h + 4, align: 'right' }, (id) => openDialog(adds.find((a) => a.id === id)!.dialog))
    })
  }

  const search_ = (
    <View className={cn('flex-row items-center', wide && (D ? 'w-64' : 'w-44 max-w-64 grow'))}>
      <Icon as={Search} size={14} tone="muted-foreground" style={{ position: 'absolute', left: 9, zIndex: 1 }} />
      <Input
        ref={search}
        testID="library-search"
        value={q}
        onChangeText={(v) => setLibrary({ q: v })}
        placeholder={segment === 'skills' ? t('Skills suchen …') : t('MCP-Server suchen …')}
        className={cn('min-w-0 flex-1 pl-8', D && 'h-7 min-h-7 text-xs', q ? 'pr-8' : wide && D ? 'pr-9' : '')}
        autoCorrect={false}
        autoCapitalize="none"
      />
      {q ? (
        <Pressable accessibilityRole="button" onPress={() => setLibrary({ q: '' })} hitSlop={8} className="absolute right-2" accessibilityLabel={t('Suche leeren')}><Icon as={X} size={14} tone="muted-foreground" /></Pressable>
      ) : wide && D ? <Kbd className="absolute right-1.5">/</Kbd> : null}
    </View>
  )
  const segments = (
    <Segmented
      value={segment}
      grow={!wide}
      onChange={(v) => setLibrary({ segment: v })}
      options={[
        { id: 'skills', label: `${t('Skills')}${inv ? `  ${inv.skills.length}` : ''}`, testID: 'segment-skills' },
        { id: 'mcps', label: `${t('MCP-Server')}${inv ? `  ${inv.mcps.length}` : ''}`, testID: 'segment-mcps' },
      ]}
    />
  )
  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5 pr-4" keyboardShouldPersistTaps="handled">
      {driftCount > 0 && <Chip testID="filter-drift" on={drift} tone="warning" label={t('Nicht synchron')} count={driftCount} onPress={() => setLibrary({ drift: !drift })} />}
      <Chip on={!target} label={t('Alle Ziele')} onPress={() => setLibrary({ target: null })} />
      {targets.map((tg) => (
        <Chip key={tg.id} testID={`filter-target-${tg.id}`} on={target === tg.id} label={`${tg.label}${tg.enabled ? '' : ` (${t('aus')})`}`}
          count={all.filter((r) => r.status[tg.id] && r.status[tg.id] !== 'missing').length}
          onPress={() => setLibrary({ target: target === tg.id ? null : tg.id })} />
      ))}
    </ScrollView>
  )
  // The inbox's toolbar: one row of controls on wide screens, stacked rows on phones; the filter chips under it.
  const toolbar = wide ? (
    <TabBar>
      <View className="flex-row flex-wrap items-center gap-2">
        {segments}
        {search_}
        <Segmented value={enabled} onChange={(v) => setLibrary({ enabled: v })} options={[{ id: 'all', label: t('Alle') }, { id: 'on', label: t('Ein') }, { id: 'off', label: t('Aus') }]} />
        <View className="flex-1" />
        <Button variant="ghost" size="icon-sm" onPress={() => loadLibrary()} accessibilityLabel={t('Neu laden')} {...({ dataSet: { tip: t('Neu laden') } } as object)}><Icon as={RefreshCw} size={14} /></Button>
        <View ref={addRef} collapsable={false}>
          <Button size="sm" onPress={add} testID="library-add"><Icon as={Plus} size={14} tone="primary-foreground" /><Text>{t('Hinzufügen')}</Text></Button>
        </View>
      </View>
      {chips}
    </TabBar>
  ) : (
    <TabBar>
      <View className="flex-row">{segments}</View>
      {search_}
      {chips}
    </TabBar>
  )

  let body
  if (!inv && (loading || !error)) {
    body = grid
      ? <View className="-m-1 flex-row flex-wrap">{[0, 1, 2, 3, 4, 5].map((i) => <View key={i} className="p-1" style={{ width: `${100 / cols}%` }}><SkeletonCard /></View>)}</View>
      : <View className="gap-2">{[0, 1, 2, 3, 4].map((i) => <SkeletonCard key={i} />)}</View>
  } else if (!inv) {
    body = <Empty title={t('Bibliothek nicht erreichbar')} text={error || ''} action={{ label: t('Erneut versuchen'), onPress: () => loadLibrary() }} />
  } else if (!targets.length) {
    body = <Empty title={t('Keine Ziele gefunden')} text={t('Agentbox sucht in ~/.hermes (mit Profilen), ~/.claude, den Claude-Konten weiterer Agent-Runner (Plugins) und ~/.codex. Weitere Ziele: AGENTBOX_UI_LIBRARY_TARGETS.')} />
  } else if (!rows.length) {
    body = filtered
      ? <Empty title={t('Nichts gefunden')} text={t('Kein Eintrag passt zu Suche und Filtern.')} action={{ label: t('Filter zurücksetzen'), onPress: () => setLibrary({ q: '', target: null, drift: false, enabled: 'all' }) }} />
      : segment === 'skills'
        ? <Empty title={t('Noch keine Skills')} text={t('Lege einen Skill an oder importiere einen; er landet in den Zielen, die du wählst.')} action={{ label: t('Neuer Skill'), onPress: () => openDialog(WRITE.dialog) }} />
        : <Empty title={t('Noch keine MCP-Server')} text={onBox ? t('Verbinde deine erste App, dann kann Ace damit arbeiten.') : t('Füge einen Server hinzu, per Formular oder als JSON aus einer README.')} action={{ label: t(firstApp.label), onPress: () => openDialog(firstApp.dialog) }} />
  } else if (grid) {
    body = (
      <View className="-m-1 flex-row flex-wrap">
        {rows.map((r) => <View key={r.name} className="p-1" style={{ width: `${100 / cols}%` }}><ItemCard row={r} targets={targets} grid connection={connectionOf(r)} onSwitch={onSwitch} /></View>)}
      </View>
    )
  } else {
    body = <View className="gap-2">{rows.map((r) => <ItemCard key={r.name} row={r} targets={targets} grid={false} connection={connectionOf(r)} onSwitch={onSwitch} />)}</View>
  }
  const errors = targets.filter((tg) => tg.error)

  return (
    <View className="flex-1" testID="library">
      {toolbar}
      <ScrollView className="flex-1" contentContainerClassName="flex-grow gap-4" contentContainerStyle={{ paddingHorizontal: page.pad, paddingTop: 16, paddingBottom: wide ? 40 : 112 }} keyboardShouldPersistTaps="handled">
        {errors.length > 0 && <Notice tone="warning" icon={AlertTriangle} title={errors.map((tg) => `${tg.label}: ${tg.error}`).join(' · ')} />}
        {body}
        {segment === 'mcps' && <PrivateConnections query={q} />}
      </ScrollView>
      {!wide && (
        // Like "Neuer Chat" on the board: 16 above the bottom bar (this view ends at the bar), on the page edge.
        <Button size="lg" className={cn('absolute rounded-full', D && 'bottom-4 right-4')} style={[D ? null : { right: page.pad, bottom: 16 }, shadow('lg')]} onPress={() => setAddSheet(true)} testID="library-add" accessibilityLabel={t('Hinzufügen')}>
          <Icon as={Plus} tone="primary-foreground" /><Text>{t('Hinzufügen')}</Text>
        </Button>
      )}
      <BottomSheet open={addSheet} onClose={() => setAddSheet(false)}>
        <SectionLabel className="mb-1 px-1">{t('Hinzufügen')}</SectionLabel>
        {adds.map((a) => (
          // The dialog opens once the sheet is gone: two modals at once fight over the focus (react-native-web's focus trap).
          <Pressable key={a.id} onPress={() => { setAddSheet(false); setTimeout(() => openDialog(a.dialog), 240) }} className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent" accessibilityRole="button">
            <Icon as={a.icon} size={18} tone="muted-foreground" /><Text className="flex-1 text-touch">{t(a.label)}</Text>
          </Pressable>
        ))}
      </BottomSheet>
      <Detail />
      <Dialogs />
    </View>
  )
}

function Dialogs() {
  const dialog = useLibrary((s) => s.dialog)
  const close = () => setLibrary({ dialog: null })
  if (!dialog) return null
  if (dialog.kind === 'find') return <FinderDialog kind={dialog.what} start={dialog.start} onClose={() => { close(); loadLibrary(true) }} />
  if (dialog.kind === 'new-skill') return <SkillEditor onClose={close} />
  if (dialog.kind === 'edit-skill') return <SkillEditor name={dialog.name} target={dialog.target} onClose={close} />
  if (dialog.kind === 'import-skill') return <ImportDialog onClose={close} />
  if (dialog.kind === 'add-mcp') return <McpForm onClose={close} />
  if (dialog.kind === 'edit-mcp') return <McpForm name={dialog.name} target={dialog.target} onClose={close} />
  return <SyncDialog item={dialog.item} source={dialog.source} targets={dialog.targets} onClose={close} />
}
/** Memo'd: a tab's root stays put while another tab is shown (docs/performance.md). */
export const Library = memo(LibraryRoot)
