import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Linking, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowLeft, ChevronRight, ExternalLink, Info, ListTodo, Maximize2, MessageSquare, TriangleAlert, Wrench } from 'lucide-react-native'
import type { AgentInfo, AgentItem, AgentSourceInfo } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Segmented } from '@/components/ui/segmented'
import { SectionLabel } from '@/components/ui/section-label'
import { ReadAloud } from '@/components/ReadAloud'
import { Markdown } from '@/components/Markdown'
import { useChatMono, useChatText } from '@/lib/chat-size'
import { Chip } from '@/components/library/parts'
import { AGENT_STATE, agentBusy, agentStateLabel, backgroundTaskText } from '@/components/status'
import { cachedAgents, cachedAgentTimeline, loadAgents as fetchAgents, loadAgentTimeline, sessionOf, useStore } from '@/lib/store'
import { SyncBar } from '@/components/SyncBar'
import { ThreadList } from '@/components/thread/ThreadList'
import { toolLabel } from '@/lib/tool-label'
import { cn } from '@/lib/utils'
import { clock, relTime, t } from '@/lib/i18n'
import { showThread } from '@/lib/nav'
import { agentIcon, agentKindLabel, agentMatchNote, agentViaNote, taskKindLabel } from '@/lib/agents'
import { buildAgentTree, countNodes, filterTree, initiallyFolded, pathTo, treeRows, type AgentFilter, type TreeNode } from '@/lib/agent-tree'
import { AgentCrumbs, AgentTreeRows, nodeInfo, rootState, type TreeDensity } from './AgentTree'

const REL: Record<string, string> = { created: 'gestartet', steers: 'gesteuert', watches: 'beobachtet' }
const relation = (agent: AgentInfo) => agent.via === 'workspace' ? t('beobachtet') : t(REL[agent.rel] || agent.rel || '')
const FILTERS: { id: AgentFilter; label: string; tone?: 'warning' }[] = [
  { id: 'all', label: 'Alle' }, { id: 'active', label: 'Aktiv' }, { id: 'waiting', label: 'Wartet', tone: 'warning' }, { id: 'done', label: 'Fertig' },
]
const NO_FOLD = new Set<string>()
const ts = (iso?: string | null) => (iso ? Date.parse(iso) / 1000 : undefined)

/** The flat list (the "Liste" view): one row per agent, as before the tree. */
function AgentRow({ a, onPress }: { a: AgentInfo; onPress: () => void }) {
  const st = AGENT_STATE[a.state] || AGENT_STATE.unknown
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className={cn('min-h-16 flex-row items-center gap-3 border-b border-border py-3 active:bg-accent', a.archived && 'opacity-50')}>
      <Icon as={agentIcon(a)} size={20} tone="muted-foreground" />
      <View className="flex-1 gap-0.5">
        <Text className="text-touch font-medium" numberOfLines={1}>{a.title || a.id.slice(0, 8)}</Text>
        <View className="flex-row items-center gap-1.5">
          <View className={cn('h-1.5 w-1.5 rounded-full', st.dot)} />
          <Text className={cn('text-xs text-muted-foreground', st.text)} numberOfLines={1}>{agentKindLabel(a)} · {agentStateLabel(a)} · {relation(a)}{a.provider !== 'hermes' && a.account ? ` · ${a.account}` : ''}{a.updatedAt ? ` · ${relTime(Date.parse(a.updatedAt) / 1000)}` : ''}</Text>
        </View>
        {a.state === 'background' && !!backgroundTaskText(a) && <Text className="text-xs text-muted-foreground" numberOfLines={2}>{t('Im Hintergrund')}: {backgroundTaskText(a)}</Text>}
        {!!a.goal && <Text className="text-xs text-muted-foreground" numberOfLines={2}>{t('Ziel')}: {a.goal}</Text>}
        {!!agentMatchNote(a.match) && <Text className="text-meta italic text-muted-foreground">{agentMatchNote(a.match)}</Text>}
        {!!a.successorOf && <Text className="text-meta text-muted-foreground" numberOfLines={1}>{t('Nachfolger von {title}', { title: a.predecessorTitle || a.successorOf.slice(0, 8) })}</Text>}
        {!!agentViaNote(a.via) && <Text className="text-meta italic text-muted-foreground">{agentViaNote(a.via)}</Text>}
      </View>
      <Icon as={ChevronRight} size={16} tone="muted-foreground" />
    </Pressable>
  )
}

function ItemView({ it }: { it: AgentItem }) {
  const chat = useChatText()
  const mono = useChatMono()
  const [open, setOpen] = useState(false)
  if (it.role === 'user') return <View className="items-end"><View className="max-w-[85%] rounded-2xl rounded-br-md bg-muted px-3.5 py-2"><Text selectable style={chat}>{it.text}</Text></View></View>
  if (it.role === 'assistant') return <ReadAloud text={it.text || ''}><Markdown chat text={it.text || ''} /></ReadAloud>
  if (it.role === 'tool') {
    return (
      <View className="items-start">
        <Pressable accessibilityRole="button" onPress={() => setOpen((o) => !o)} className="min-h-9 max-w-full flex-row items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1.5">
          <Icon as={Wrench} size={12} tone="muted-foreground" />
          <Text className="text-xs text-muted-foreground">{t(toolLabel(it.toolName))}</Text>
          {!!it.summary && <Text className="shrink text-xs text-muted-foreground" numberOfLines={1}>· {it.summary}</Text>}
        </Pressable>
        {open && !!it.text && <Text selectable className="mt-1.5 w-full rounded-md bg-muted/60 p-2 font-mono" style={mono}>{it.text}</Text>}
      </View>
    )
  }
  if (it.role === 'todo') {
    return (
      <View className="gap-1 rounded-lg border border-border p-3">
        <View className="flex-row items-center gap-1.5"><Icon as={ListTodo} size={14} tone="muted-foreground" /><Text className="text-xs font-semibold text-muted-foreground">Todos</Text></View>
        {it.todos?.map((td, i) => <Text key={i} className={cn('text-sm', td.done && 'text-muted-foreground line-through')}>{td.done ? '☑' : '☐'} {td.text}</Text>)}
      </View>
    )
  }
  return (
    <View className="flex-row items-start gap-2">
      {it.role === 'error' && <Icon as={TriangleAlert} size={14} tone="destructive" />}
      <Text className={cn('flex-1 text-xs', it.role === 'error' ? 'text-destructive' : 'text-muted-foreground')}>{it.text}</Text>
    </View>
  )
}

/** A source the backend cannot reach right now: its agents' states may be stale. */
function SourceNotice({ sources }: { sources: AgentSourceInfo[] }) {
  const down = sources.filter((x) => !x.connected)
  if (!down.length) return null
  return (
    <View className="gap-1 border-b border-border bg-warning/5 px-4 py-2" testID="agents-source-notice">
      {down.map((x) => (
        <View key={x.id} className="flex-row items-center gap-1.5">
          <Icon as={TriangleAlert} size={13} tone="warning-foreground" />
          <Text className="flex-1 text-xs text-warning-foreground">{t('{label} nicht erreichbar – Status kann veraltet sein.', { label: x.label })}</Text>
        </View>
      ))}
    </View>
  )
}

function Fact({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  if (!value) return null
  return (
    <View className="flex-row gap-4">
      <Text className="w-28 text-xs text-muted-foreground">{label}</Text>
      <Text selectable className={cn('flex-1 text-xs', mono && 'font-mono')} numberOfLines={1}>{value}</Text>
    </View>
  )
}

/** Above an agent's transcript: its state, goal and facts, then the agents and tasks under it. */
function DetailHead({ node, onOpen }: { node: TreeNode; onOpen: (n: TreeNode) => void }) {
  const info = nodeInfo(node)
  const st = AGENT_STATE[info.state] || AGENT_STATE.unknown
  const a = node.kind === 'agent' ? node.agent : null
  const children = treeRows(node.children, NO_FOLD)
  return (
    <View className="gap-5 pb-4">
      <View className="gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3" testID="agent-detail-card">
        <View className="flex-row items-center gap-2">
          <View className={cn('h-2 w-2 rounded-full', node.kind === 'task' ? 'bg-primary' : st.dot)} />
          <Text className={cn('flex-1 text-touch font-medium', st.text)}>{a ? agentStateLabel(a) : t('läuft im Hintergrund')}</Text>
        </View>
        {!!info.goal && <Text className="text-dense text-muted-foreground">{info.goal}</Text>}
        <View className="gap-1.5 border-t border-border pt-2.5">
          {a ? (
            <>
              <Fact label={t('Agent')} value={`${agentKindLabel(a)}${a.provider !== 'hermes' && a.account ? ` · ${a.account}` : ''}`} />
              <Fact label={t('Gestartet')} value={a.createdAt ? `${relation(a)} · ${clock(ts(a.createdAt))}` : relation(a)} />
              <Fact label={t('Modell')} value={a.model} />
              <Fact label={t('Ordner')} value={a.cwd} mono />
              <Fact label={t('Nachfolger von')} value={a.successorOf ? a.predecessorTitle || a.successorOf.slice(0, 8) : null} />
            </>
          ) : node.kind === 'task' ? (
            <>
              <Fact label={t('Art')} value={taskKindLabel(node.task.kind)} />
              <Fact label={t('Gehört zu')} value={node.parent.title || node.parent.id.slice(0, 8)} />
              <Fact label={t('Gestartet')} value={clock(ts(node.task.startedAt))} />
            </>
          ) : null}
        </View>
      </View>
      {children.length > 0 && (
        <View className="gap-1.5">
          <SectionLabel>{`${t('Unteragents')} · ${node.children.length}`}</SectionLabel>
          <View className="rounded-xl border border-border bg-card px-3 py-1">
            <AgentTreeRows rows={children} density="compact" onOpen={onOpen} onToggle={() => {}} />
          </View>
        </View>
      )}
      {a && <SectionLabel>{t('Verlauf')}</SectionLabel>}
      {node.kind === 'task' && <Text className="text-xs text-muted-foreground">{t('Hintergrundaufgaben haben kein eigenes Protokoll. Ihr Ergebnis steht im Verlauf von {title}.', { title: node.parent.title || node.parent.id.slice(0, 8) })}</Text>}
    </View>
  )
}

const ReadOnlyNote = () => (
  <View className="flex-row items-center gap-2 border-t border-border px-4 py-2.5">
    <Icon as={Info} size={14} tone="muted-foreground" />
    <Text className="flex-1 text-xs text-muted-foreground">{t('Nur lesen. Steuern kannst du die Agents über Ace im Chat.')}</Text>
  </View>
)

/**
 * Agents of a session (those of plugin agent sources, ADR 0033, and Hermes' own subagents / terminal runs)
 * as a tree under Hermes, and their read-only transcripts (no input, nothing that changes an agent).
 * A screen on the phone (app/agents/[id].tsx), the split pane on the desktop (embedded); `wide` is the desktop's
 * full overview (tree left, the selected agent right).
 */
export function AgentPane({ id, agent: agentParam, embedded = false, wide = false, onBack, onWide }: { id: string; agent?: string; embedded?: boolean; wide?: boolean; onBack: () => void; onWide?: (wide: boolean) => void }) {
  const insets = useSafeAreaInsets()
  // Cached agents and transcripts render at once; fresh ones replace them when they arrive.
  const [agents, setAgents] = useState<AgentInfo[] | null>(() => cachedAgents(id)?.agents ?? null)
  const [sources, setSources] = useState<AgentSourceInfo[]>(() => cachedAgents(id)?.sources ?? [])
  const [selected, setSelected] = useState<string | null>(agentParam || null)
  const [items, setItems] = useState<AgentItem[] | null>(() => (agentParam ? cachedAgentTimeline(agentParam) : null))
  const [refreshing, setRefreshing] = useState(false)
  const [mode, setMode] = useState<'tree' | 'list'>('tree')
  const [filter, setFilter] = useState<AgentFilter>('all')
  const [rootOpen, setRootOpen] = useState(true)
  const [folded, setFolded] = useState<Set<string> | null>(null)
  const session = useStore((s) => sessionOf(s, id))
  // A source switched on or off, or its connection changed (SSE agents): the list follows.
  const sourcesKey = useStore((s) => s.inbox.agentSources.map((x) => `${x.id}:${x.connected}`).join(','))

  const tree = useMemo(() => buildAgentTree(agents ?? []), [agents])
  useEffect(() => { if (agents && !folded) setFolded(initiallyFolded(tree)) }, [tree])
  const counts = useMemo(() => countNodes(tree), [tree])
  const rows = useMemo(() => treeRows(filterTree(tree, filter), filter === 'all' ? folded ?? NO_FOLD : NO_FOLD), [tree, filter, folded])
  const path = selected ? pathTo(tree, selected) : []
  const node = path[path.length - 1]
  // Before the list is loaded the selection is an agent id (from a chat's agent card).
  const agentId = node ? (node.kind === 'agent' ? node.agent.id : null) : selected
  const agent = node?.kind === 'agent' ? node.agent : agents?.find((a) => a.id === agentId)

  const loadAgents = useCallback(async (quiet = false) => {
    try { const r = await fetchAgents(id, quiet); setAgents(r.agents); setSources(r.sources) } catch { setAgents((a) => a ?? []) }
  }, [id])
  const loadTimeline = useCallback(async (aid: string, quiet = false) => { try { setItems((await loadAgentTimeline(aid, quiet)).items) } catch { setItems((x) => x ?? []) } }, [])
  // With a cached copy on screen, refreshes are quiet (no progress bar).
  useEffect(() => { loadAgents(!!cachedAgents(id)) }, [loadAgents, sourcesKey])
  useEffect(() => {
    if (!agentId) { setItems(null); return }
    const cached = cachedAgentTimeline(agentId)
    setItems(cached)
    loadTimeline(agentId, !!cached)
    if (!agentBusy(agent?.state)) return
    const timer = setInterval(() => loadTimeline(agentId, true), 3000)
    return () => clearInterval(timer)
  }, [agentId, agents?.length])

  const density: TreeDensity = embedded ? 'desktop' : 'touch'
  const open = (n: TreeNode) => setSelected(n.key)
  const toggle = (key: string) => setFolded((f) => { const next = new Set(f ?? NO_FOLD); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const back = () => (wide ? onWide?.(false) : selected && !agentParam ? setSelected(null) : onBack())
  const refresh = <RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await loadAgents(); setRefreshing(false) }} />

  const filters = (
    <View className="flex-row flex-wrap gap-1.5 border-b border-border px-4 py-2.5" testID="agent-filters">
      {FILTERS.map((f) => <Chip key={f.id} on={filter === f.id} label={t(f.label)} count={counts[f.id]} tone={f.tone} onPress={() => setFilter(f.id)} testID={`agent-filter-${f.id}`} />)}
    </View>
  )
  const treeView = agents === null ? <ActivityIndicator className="mt-10" /> : (
    <ScrollView contentContainerClassName="px-4 pb-10 pt-2" refreshControl={refresh}>
      {agents.length === 0 ? <Text className="py-10 text-center text-muted-foreground">{t('Keine Agents.')}</Text> : (
        <>
          <AgentTreeRows rows={rows} density={density} selected={wide ? selected : null} onOpen={open} onToggle={toggle}
            root={{ status: t('Orchestriert diesen Chat'), time: clock(session?.createdAt), state: rootState(agents, !!session?.running), count: counts.all, open: rootOpen, onToggle: () => setRootOpen((o) => !o) }} />
          {rows.length === 0 && <Text className="py-6 text-center text-sm text-muted-foreground">{t('Keine Agents in diesem Filter.')}</Text>}
        </>
      )}
    </ScrollView>
  )
  const detail = node || agentId ? (
    items === null && agentId ? <ActivityIndicator className="mt-10" /> : (
      <ThreadList rows={[...(items ?? [])].reverse().map((it, i) => ({ key: `p${(items?.length ?? 0) - i}`, kind: 'msg', it }))} renderRow={(r) => <ItemView it={r.it} />}
        footer={node ? <DetailHead node={node} onOpen={open} /> : items?.length ? undefined : <Text className="py-10 text-center text-muted-foreground">{t('Noch nichts da.')}</Text>} />
    )
  ) : null
  const deepLink = !!agent?.deepLink && (
    <Button variant={wide ? 'outline' : 'ghost'} size="sm" onPress={() => Linking.openURL(agent.deepLink!).catch(() => {})} accessibilityLabel={agent.deepLinkLabel ? t('In {app} öffnen', { app: agent.deepLinkLabel }) : t('In der App des Agents öffnen')}>
      <Icon as={ExternalLink} size={16} />
      <Text>{agent.deepLinkLabel ? t('In {app} öffnen', { app: agent.deepLinkLabel }) : t('Öffnen')}</Text>
    </Button>
  )
  const title = node ? nodeInfo(node).title : agent ? agent.title || agent.id.slice(0, 8) : t('Agents')

  // The desktop's full overview: the tree on the left, the selected agent on the right.
  if (wide) {
    return (
      <View className="flex-1 flex-row bg-background" testID="agents-overview">
        <View className="w-[460px] border-r border-border">
          <View className="h-14 flex-row items-center gap-2 px-2.5">
            <Button variant="ghost" size="icon-sm" onPress={back} accessibilityLabel={t('Zurück')}><Icon as={ArrowLeft} size={16} /></Button>
            <View className="min-w-0 flex-1">
              <Text className="text-base font-semibold">{t('Agents')}</Text>
              {!!session?.title && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{session.title}</Text>}
            </View>
          </View>
          <SourceNotice sources={sources} />
          {filters}
          {treeView}
        </View>
        <View className="min-w-0 flex-1">
          <View className="h-14 flex-row items-center gap-2 border-b border-border px-6">
            <View className="min-w-0 flex-1">{node && <AgentCrumbs path={path} desktop onRoot={() => setSelected(null)} onOpen={open} />}</View>
            <Button variant="ghost" size="sm" onPress={() => showThread(id)}><Icon as={MessageSquare} size={16} /><Text>{t('Im Chat zeigen')}</Text></Button>
            {deepLink}
          </View>
          {node ? (
            <View className="min-h-0 flex-1">
              <View className="gap-1 px-6 pt-6"><Text className="text-[22px] font-semibold" numberOfLines={1}>{title}</Text><Text className="text-sm text-muted-foreground" numberOfLines={1}>{nodeInfo(node).status}</Text></View>
              <View className="min-h-0 max-w-[780px] flex-1 pt-4">{detail}</View>
            </View>
          ) : <Text className="mt-16 text-center text-sm text-muted-foreground">{t('Wähle links einen Agent, um seinen Verlauf zu sehen.')}</Text>}
          <ReadOnlyNote />
        </View>
      </View>
    )
  }

  return (
    <View className="flex-1 bg-background">
      <View className={cn('flex-row items-center gap-1 border-b border-border px-1 pb-1', embedded && 'h-12 pb-0')} style={embedded ? undefined : { paddingTop: insets.top + 2 }}>
        <Button variant="ghost" size="icon" onPress={back} accessibilityLabel={t('Zurück')}><Icon as={ArrowLeft} /></Button>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-[16px] font-semibold" numberOfLines={1}>{title}</Text>
          {node ? <AgentCrumbs path={path} onRoot={() => setSelected(null)} onOpen={open} />
            : !!session?.title && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{session.title}</Text>}
        </View>
        {selected ? deepLink : (
          <View className="flex-row items-center gap-1 pr-2">
            <Segmented value={mode} onChange={setMode} fit options={[{ id: 'tree', label: t('Baum'), testID: 'agents-mode-tree' }, { id: 'list', label: t('Liste'), testID: 'agents-mode-list' }]} />
            {embedded && onWide && <Button variant="ghost" size="icon-sm" onPress={() => onWide(true)} accessibilityLabel={t('Übersicht')} testID="agents-wide" {...({ dataSet: { tip: t('Übersicht') } } as object)}><Icon as={Maximize2} size={16} /></Button>}
          </View>
        )}
      </View>
      <SyncBar />
      {!selected && <SourceNotice sources={sources} />}
      {selected ? detail : mode === 'tree' ? <>{filters}{treeView}</> : agents === null ? <ActivityIndicator className="mt-10" /> : (
        <FlatList
          data={[...agents].sort((a, b) => Number(a.archived) - Number(b.archived))}
          keyExtractor={(a) => a.id}
          contentContainerClassName="px-4 pb-10"
          refreshControl={refresh}
          renderItem={({ item }) => <AgentRow a={item} onPress={() => setSelected(item.id)} />}
          ListEmptyComponent={<Text className="py-10 text-center text-muted-foreground">{t('Keine Agents.')}</Text>}
        />
      )}
      {!embedded && selected && <View style={{ paddingBottom: insets.bottom }}><ReadOnlyNote /></View>}
    </View>
  )
}
