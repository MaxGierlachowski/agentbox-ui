// "Heute" (today): a pull-only overview inside the Inbox section (14 §7.2, 06 §5/§7), next to the history.
// Four lines of "what is going on right now", nothing new to act on beyond what "Braucht dich" already offers:
// 1. running now  -- board cards in Doing, with their agents.
// 2. needs you     -- the inbox's own open count (its cards are the "Braucht dich" pane).
// 3. reported today, per routine -- the system bot's posts from today, one per card/topic, with a thumbs
//    reaction (feedback only; does not answer the post -- its own yes/no/later/act buttons still do that).
// 4. Kanban counts -- `hermes kanban stats --json` (hermes-admin.mjs), the one place Hermes Kanban task
//    state surfaces here; never a board card of its own.
import { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { CircleDot, ListTodo, ShieldAlert, ThumbsDown, ThumbsUp } from 'lucide-react-native'
import type { QuickChat } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { EmptyBox } from '@/components/ui/empty'
import { botPostChoice, setInboxView, useStore } from '@/lib/store'
import { dayLabel, relTime, t } from '@/lib/i18n'
import { showThread } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'

function Row({ children, className, onPress, testID }: { children: React.ReactNode; className?: string; onPress?: () => void; testID?: string }) {
  const Comp = onPress ? Pressable : View
  return <Comp className={cn('flex-row items-center gap-2 rounded-lg border border-border/70 bg-card px-3 py-2.5', onPress && 'web:cursor-pointer web:hover:bg-muted/50', className)} testID={testID} {...(onPress ? { onPress, accessibilityRole: 'button' as const } : {})}>{children}</Comp>
}

function SectionLabel({ label, count }: { label: string; count: number }) {
  return (
    <View className="mb-2 flex-row items-center gap-2">
      <Text className={cn('font-medium text-foreground/90', D ? 'text-label' : 'text-sm')}>{label}</Text>
      <Text className={cn('font-medium tabular-nums text-muted-foreground', D ? 'text-label' : 'text-sm')}>{count}</Text>
    </View>
  )
}

/** The system bot's posts reported today, one row per routine (its card, or the post itself without one). */
function routinesToday(items: Record<string, QuickChat>) {
  const todayLabel = dayLabel(Math.floor(Date.now() / 1000))
  const posts = Object.values(items).filter((q): q is QuickChat & { bot: NonNullable<QuickChat['bot']> } => !!q.bot && !q.archivedAt && dayLabel(q.createdAt) === todayLabel)
  const byRoutine = new Map<string, QuickChat & { bot: NonNullable<QuickChat['bot']> }>()
  for (const p of posts.sort((a, b) => b.createdAt - a.createdAt)) {
    const key = p.bot.cardId || p.id
    if (!byRoutine.has(key)) byRoutine.set(key, p)
  }
  return [...byRoutine.values()].sort((a, b) => b.createdAt - a.createdAt)
}

const VOTE_ICON = { up: ThumbsUp, down: ThumbsDown } as const

function RoutineRow({ item }: { item: QuickChat & { bot: NonNullable<QuickChat['bot']> } }) {
  const vote = item.bot.vote || null
  const label = item.bot.cardTitle || item.title
  return (
    <Row>
      <View className="min-w-0 flex-1">
        <Text className="text-dense" numberOfLines={1}>{label}</Text>
        <Text className="text-meta text-muted-foreground" numberOfLines={1}>{relTime(item.createdAt)} · {item.message?.text || item.title}</Text>
      </View>
      {(['up', 'down'] as const).map((v) => (
        <Button
          key={v}
          variant="ghost"
          size="icon-sm"
          disabled={vote === v}
          onPress={() => botPostChoice(item.id, v === 'up' ? 'vote-up' : 'vote-down')}
          accessibilityLabel={v === 'up' ? t('Gut') : t('Schlecht')}
          testID={`heute-vote-${v}-${item.id}`}
        >
          <Icon as={VOTE_ICON[v]} size={16} tone={vote === v ? 'primary' : 'muted-foreground'} />
        </Button>
      ))}
    </Row>
  )
}

/** The Hermes Kanban task counts (read-only); nothing while the backend has no CLI or no board. */
function KanbanCounts() {
  const kanban = useStore((s) => s.kanban)
  if (!kanban) return null
  const items: { key: 'running' | 'blocked' | 'todo'; label: string }[] = [
    { key: 'running', label: t('läuft') },
    { key: 'blocked', label: t('blockiert') },
    { key: 'todo', label: t('offen') },
  ]
  return (
    <Row testID="heute-kanban">
      <Icon as={ListTodo} size={16} tone="muted-foreground" />
      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-4 gap-y-1">
        {items.map((x) => (
          <View key={x.key} className="flex-row items-center gap-1">
            <Text className="text-sm font-medium tabular-nums">{kanban[x.key]}</Text>
            <Text className="text-meta text-muted-foreground">{x.label}</Text>
          </View>
        ))}
      </View>
      <Text className="text-meta text-muted-foreground">{t('Hermes Kanban')}</Text>
    </Row>
  )
}

function HeuteRoot() {
  const sessions = useStore((s) => s.sessions)
  const openCount = useStore((s) => s.inbox.open.length)
  const quickItems = useStore((s) => s.quick.items)
  const running = useMemo(() => Object.values(sessions).filter((s) => s.column === 'doing'), [sessions])
  const routines = useMemo(() => routinesToday(quickItems), [quickItems])

  return (
    <View className="gap-6" testID="heute-view">
      <View>
        <SectionLabel label={t('Läuft gerade')} count={running.length} />
        {running.length ? (
          <View className="gap-2" testID="heute-running">
            {running.map((s) => (
              <Row key={s.id} onPress={() => showThread(s.id)} testID={`heute-running-${s.id}`}>
                <Icon as={CircleDot} size={14} tone="primary" />
                <View className="min-w-0 flex-1">
                  <Text className="text-dense" numberOfLines={1}>{s.title || '—'}</Text>
                  {!!s.agents?.length && <Text className="text-meta text-muted-foreground" numberOfLines={1}>{s.agents.map((a) => a.title || a.id).join(', ')}</Text>}
                </View>
              </Row>
            ))}
          </View>
        ) : <EmptyBox>{t('Nichts läuft gerade.')}</EmptyBox>}
      </View>

      <View>
        <SectionLabel label={t('Braucht dich')} count={openCount} />
        {openCount ? (
          <Row onPress={() => setInboxView('verlauf')} testID="heute-needs-you">
            <Icon as={ShieldAlert} size={16} tone="warning-foreground" />
            <Text className="flex-1 text-dense">{t('{n} offene Freigaben oder Rückfragen', { n: openCount })}</Text>
          </Row>
        ) : <EmptyBox>{t('Nichts offen – keine Freigaben oder Rückfragen.')}</EmptyBox>}
      </View>

      <View>
        <SectionLabel label={t('Heute gemeldet')} count={routines.length} />
        {routines.length ? (
          <View className="gap-2" testID="heute-routines">{routines.map((it) => <RoutineRow key={it.id} item={it} />)}</View>
        ) : <EmptyBox>{t('Heute noch nichts gemeldet.')}</EmptyBox>}
      </View>

      <KanbanCounts />
    </View>
  )
}

export const Heute = HeuteRoot
