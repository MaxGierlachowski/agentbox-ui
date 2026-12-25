// The agents of a chat as a tree (Doop components AgentNode, AgentBranch, AgentsButton, AgentCrumbs): Hermes at the
// root, its agents, their successors and background tasks under them, joined by hairline connectors.
import { Fragment } from 'react'
import { Pressable, View } from 'react-native'
import { Bot, ChevronDown, ChevronRight, Sparkles, type LucideIcon } from 'lucide-react-native'
import type { AgentInfo, AgentState } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { AGENT_STATE, agentStateLabel } from '@/components/status'
import { agentIcon, agentKindLabel, agentMatchNote, agentViaNote, taskIcon, taskKindLabel } from '@/lib/agents'
import type { TreeNode, TreeRow } from '@/lib/agent-tree'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export type TreeDensity = 'touch' | 'desktop' | 'compact'

// Tile size and top padding per density; a connector meets the middle of the parent's tile.
const SIZE: Record<TreeDensity, { tile: number; pad: number; indent: number }> = {
  touch: { tile: 24, pad: 10, indent: 24 },
  desktop: { tile: 24, pad: 8, indent: 24 },
  compact: { tile: 20, pad: 5, indent: 20 },
}
const LINE = 'bg-border'

const ts = (iso?: string | null) => (iso ? Date.parse(iso) / 1000 : undefined)

/** Title, status line, goal, icon and state of a node, the same for agents and their background tasks. */
export function nodeInfo(n: TreeNode) {
  if (n.kind === 'task') {
    return {
      title: n.task.description || taskKindLabel(n.task.kind), icon: taskIcon(n.task.kind), state: 'background' as AgentState,
      status: `${taskKindLabel(n.task.kind)} · ${t('im Hintergrund')}`, goal: null, time: relTime(ts(n.task.startedAt)), archived: false,
    }
  }
  const a = n.agent
  return {
    title: a.title || a.id.slice(0, 8), icon: agentIcon(a), state: a.state,
    status: `${agentKindLabel(a)}${a.provider !== 'hermes' && a.account ? ` · ${a.account}` : ''} · ${agentStateLabel(a)}`,
    goal: a.goal ? `${t('Ziel')}: ${a.goal}` : agentViaNote(a.via) ?? agentMatchNote(a.match), time: relTime(ts(a.updatedAt)), archived: a.archived,
  }
}

/** The kind icon in a small tile with the state dot on its corner; Hermes gets a filled tile. */
function Tile({ icon, state, hermes, size }: { icon: LucideIcon; state: AgentState; hermes?: boolean; size: number }) {
  const st = AGENT_STATE[state] || AGENT_STATE.unknown
  const busy = state === 'running' || state === 'background'
  return (
    <View style={{ width: size, height: size }} className={cn('items-center justify-center rounded-md border', hermes ? 'border-primary bg-primary' : 'border-border bg-muted')}>
      <Icon as={icon} size={size <= 20 ? 12 : 14} tone={hermes ? 'primary-foreground' : 'muted-foreground'} />
      <View className={cn('absolute -bottom-[3px] -right-[3px] h-[9px] w-[9px] rounded-full border-2 border-background', state === 'background' ? 'bg-primary' : st.dot, busy && 'web:animate-pulse')} />
    </View>
  )
}

/** Count of children and a fold caret (parents), or a chevron (leaves). */
function Trailing({ count, open, onToggle, compact }: { count?: number; open?: boolean; onToggle?: () => void; compact?: boolean }) {
  if (!count) return compact ? null : <View className="mt-[3px]"><Icon as={ChevronRight} size={16} tone="muted-foreground" /></View>
  return (
    <Pressable onPress={onToggle} hitSlop={8} accessibilityRole="button" accessibilityLabel={open ? t('Zuklappen') : t('Aufklappen')}
      className={cn('flex-row items-center gap-0.5 rounded-full border border-border bg-background pl-[7px] pr-1', compact ? 'h-5' : 'mt-px h-[22px]')}>
      <Text className="text-meta tabular-nums text-muted-foreground">{count}</Text>
      <View style={open ? undefined : { transform: [{ rotate: '-90deg' }] }}><Icon as={ChevronDown} size={14} tone="muted-foreground" /></View>
    </Pressable>
  )
}

/**
 * One row of the tree. Left of it the connector lines of its ancestors (`rails`) and its own elbow to the parent;
 * under an open parent's tile a line runs down to its first child.
 */
export function NodeRow({ title, status, goal, time, icon, state, hermes, depth, last, rails, open, count, selected, archived, density, onPress, onToggle, testID }: {
  title: string; status: string; goal?: string | null; time?: string; icon: LucideIcon; state: AgentState; hermes?: boolean
  depth: number; last: boolean; rails: boolean[]; open: boolean; count?: number; selected?: boolean; archived?: boolean
  density: TreeDensity; onPress?: () => void; onToggle?: () => void; testID?: string
}) {
  const { tile, pad, indent } = SIZE[density]
  const compact = density === 'compact'
  const st = AGENT_STATE[state] || AGENT_STATE.unknown
  const elbowHeight = pad + tile / 2
  return (
    <View className={cn('flex-row', archived && 'opacity-50')}>
      {rails.map((on, i) => (
        <View key={i} style={{ width: indent }}>{on && <View style={{ marginLeft: tile / 2 }} className={cn('w-px flex-1', LINE)} />}</View>
      ))}
      {depth > 0 && (
        <View style={{ width: indent }}>
          <View style={{ marginLeft: tile / 2, width: indent - tile / 2 - 3, height: elbowHeight, borderBottomLeftRadius: 7 }} className="border-b border-l border-border" />
          {!last && <View style={{ marginLeft: tile / 2 }} className={cn('w-px flex-1', LINE)} />}
        </View>
      )}
      <Pressable onPress={onPress} testID={testID} accessibilityRole="button" accessibilityLabel={title}
        className={cn('min-w-0 flex-1 flex-row gap-2.5 rounded-lg pr-1.5 web:transition-colors', compact && 'gap-2', selected ? '-ml-1.5 bg-accent pl-1.5' : 'active:bg-accent web:hover:bg-accent/60')}>
        <View style={{ paddingTop: pad, width: tile }} className="items-center">
          <Tile icon={icon} state={state} hermes={hermes} size={tile} />
          {open && <View className={cn('mt-[3px] w-px flex-1', LINE)} />}
        </View>
        {compact ? (
          <View style={{ paddingVertical: pad, minHeight: tile + 2 * pad }} className="min-w-0 flex-1 flex-row items-center gap-2">
            <Text className="min-w-0 flex-1 text-dense font-medium" numberOfLines={1}>{title}</Text>
            <Text className={cn('max-w-[55%] text-xs text-muted-foreground', st.text)} numberOfLines={1}>{status}</Text>
          </View>
        ) : (
          <View style={{ paddingVertical: pad }} className="min-w-0 flex-1 gap-0.5">
            <View className="flex-row items-baseline gap-2 pt-0.5">
              <Text className={cn('min-w-0 flex-1', density === 'desktop' ? 'text-sm' : 'text-touch', hermes ? 'font-semibold' : 'font-medium')} numberOfLines={1}>{title}</Text>
              {!!time && <Text className="text-meta tabular-nums text-muted-foreground">{time}</Text>}
            </View>
            <Text className={cn('text-xs text-muted-foreground', st.text)} numberOfLines={1}>{status}</Text>
            {!!goal && <Text className="text-xs text-muted-foreground" numberOfLines={2}>{goal}</Text>}
          </View>
        )}
        <View style={{ paddingTop: compact ? pad : pad + 1 }}><Trailing count={count} open={open} onToggle={onToggle} compact={compact} /></View>
      </Pressable>
    </View>
  )
}

/** Rows of a tree under the Hermes root (the root itself only when `root` is given). */
export function AgentTreeRows({ rows, root, density, selected, onOpen, onToggle }: {
  rows: TreeRow[]; root?: { status: string; time?: string; state: AgentState; count: number; open: boolean; onToggle: () => void }
  density: TreeDensity; selected?: string | null; onOpen: (n: TreeNode) => void; onToggle: (key: string) => void
}) {
  return (
    <View testID="agent-tree">
      {root && (
        <NodeRow title="Ace" hermes icon={Sparkles} state={root.state} status={root.status} time={root.time} depth={0} last rails={[]}
          open={root.open && rows.length > 0} count={root.count} density={density} onToggle={root.onToggle} onPress={root.onToggle} testID="agent-tree-root" />
      )}
      {(!root || root.open) && rows.map((r) => {
        const info = nodeInfo(r.node)
        return (
          <Fragment key={r.node.key}>
            <NodeRow {...info} depth={root ? r.depth : r.depth - 1} last={r.last} rails={root ? r.rails : r.rails.slice(1)} open={r.open}
              count={r.node.children.length || undefined} selected={selected === r.node.key} density={density}
              onPress={() => onOpen(r.node)} onToggle={() => onToggle(r.node.key)} testID={`agent-node-${r.node.key}`} />
          </Fragment>
        )
      })}
    </View>
  )
}

/** The Agent button of a chat's header: count of agents and a live dot (pulsing while one runs, amber when one waits). */
export function AgentsButton({ count, running, waiting, desktop, onPress }: { count: number; running: number; waiting: number; desktop?: boolean; onPress: () => void }) {
  const tip = running ? t('Agents ({n} laufen)', { n: running }) : t('Agents')
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('Agents')} testID="agents-button" {...({ dataSet: { tip } } as object)}
      className={cn('flex-row items-center gap-1.5 rounded-full border border-border bg-card pl-[9px] pr-2.5 active:bg-accent web:hover:bg-accent', desktop ? 'h-7' : 'h-8')}>
      <Icon as={Bot} size={16} />
      <Text className={cn('font-semibold tabular-nums', desktop ? 'text-xs' : 'text-dense')}>{count}</Text>
      {(running > 0 || waiting > 0) && <View className={cn('h-[7px] w-[7px] rounded-full', waiting ? 'bg-warning' : 'bg-info web:animate-pulse')} />}
    </Pressable>
  )
}

/** Where an agent sits in the tree: Hermes › parent › agent; every step but the last opens that node. */
export function AgentCrumbs({ path, onRoot, onOpen, desktop }: { path: TreeNode[]; onRoot: () => void; onOpen: (n: TreeNode) => void; desktop?: boolean }) {
  return (
    <View className="min-w-0 flex-row items-center gap-1" testID="agent-crumbs">
      <Pressable onPress={onRoot} className="flex-row items-center gap-1" accessibilityRole="button">
        <Icon as={Sparkles} size={12} tone="primary" /><Text className="text-xs font-medium text-primary">Ace</Text>
      </Pressable>
      {path.map((n, i) => {
        const last = i === path.length - 1
        return (
          <Fragment key={n.key}>
            <Icon as={ChevronRight} size={12} tone="muted-foreground" />
            <Pressable accessibilityRole="button" disabled={last} onPress={() => onOpen(n)} className={cn('min-w-0', last && 'shrink')}>
              <Text className={cn('text-xs', last ? 'font-medium text-foreground' : 'text-muted-foreground', desktop && 'web:hover:underline')} numberOfLines={1}>{nodeInfo(n).title}</Text>
            </Pressable>
          </Fragment>
        )
      })}
    </View>
  )
}

/** A chat's agents for the tree's root line: what runs and what waits. */
export function rootState(agents: AgentInfo[], running: boolean): AgentState {
  if (agents.some((a) => a.state === 'needs-attention')) return 'needs-attention'
  return running || agents.some((a) => a.state === 'running' || a.state === 'background') ? 'running' : 'finished'
}
