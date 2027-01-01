// "Heute" (today): a pull-only overview inside the Inbox section, next to the history.
// Six lines of "what is going on right now", nothing new to act on beyond what "Braucht dich" already offers:
// 1. running now  -- board cards in Doing, with their agents.
// 2. needs you     -- the inbox's own open count (its cards are the "Braucht dich" pane).
// 3. reported today, per routine -- the system bot's posts from today, one per card/topic, rated with a swipe
//    (right 👍, left 👎) or the large thumbs buttons (feedback only; does not answer the post -- its own
//    yes/no/later/act buttons still do that).
// 4. Kanban counts -- `hermes kanban stats --json` (hermes-admin.mjs), the one place Hermes Kanban task
//    state surfaces here; never a board card of its own.
// 5. Kanban running/blocked by title -- GET /api/kanban/active, so "läuft 3 / blockiert 2" also names what
//    is running or blocked, in plain German, without opening the board.
// 6. automations -- GET /api/kanban/routines: every active (enabled, not paused) Hermes cron job, generic
//    over any job (purpose from its own name), with schedule, last status and next run.
import { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { CircleDot, ListTodo, Repeat, ShieldAlert, ThumbsDown, ThumbsUp } from 'lucide-react-native'
import type { QuickChat, Routine } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { EmptyBox } from '@/components/ui/empty'
import { SwipeRate } from '@/components/chat/SwipeRate'
import { scheduleText } from '@/lib/schedule'
import { rateBotPost, setInboxView, useStore } from '@/lib/store'
import { LOCALE, atTime, dayLabel, relTime, t } from '@/lib/i18n'
import { showSettings, showThread } from '@/lib/nav'
import { useCan } from '@/lib/me'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SECTION_GAP } from '@/components/ui/page'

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
  const posts = Object.values(items).filter((q): q is QuickChat & { bot: NonNullable<QuickChat['bot']> } => !!q.bot && !q.bot.suggestion && !q.archivedAt && dayLabel(q.createdAt) === todayLabel)
  const byRoutine = new Map<string, QuickChat & { bot: NonNullable<QuickChat['bot']> }>()
  for (const p of posts.sort((a, b) => b.createdAt - a.createdAt)) {
    const key = p.bot.cardId || p.id
    if (!byRoutine.has(key)) byRoutine.set(key, p)
  }
  return [...byRoutine.values()].sort((a, b) => b.createdAt - a.createdAt)
}

const VOTE_ICON = { up: ThumbsUp, down: ThumbsDown } as const

function RoutineRow({ item }: { item: QuickChat & { bot: NonNullable<QuickChat['bot']> } }) {
  const vote = item.bot.reaction || null
  const label = item.bot.cardTitle || item.title
  // A swipe rates it like the buttons (👍 right, 👎 left); the buttons are large targets (44 px at least).
  return (
    <SwipeRate id={item.id} testID={`heute-routine-${item.id}`}>
      <Row>
        <View className="min-w-0 flex-1">
          <Text className="text-dense" numberOfLines={1}>{label}</Text>
          <Text className="text-meta text-muted-foreground" numberOfLines={1}>{relTime(item.createdAt)} · {item.message?.text || item.title}</Text>
        </View>
        {(['up', 'down'] as const).map((v) => (
          <Button
            key={v}
            variant="ghost"
            size="icon"
            className="-my-1.5 min-h-11 min-w-11"
            disabled={vote === v}
            onPress={() => rateBotPost(item.id, v)}
            accessibilityLabel={v === 'up' ? t('Gut') : t('Schlecht')}
            aria-selected={vote === v}
            testID={`heute-vote-${v}-${item.id}`}
          >
            <Icon as={VOTE_ICON[v]} size={20} tone={vote === v ? 'primary' : 'muted-foreground'} />
          </Button>
        ))}
      </Row>
    </SwipeRate>
  )
}

/** The Hermes Kanban task counts (read-only); nothing while the backend has no CLI or no board. Below the
 *  counts, when available, the same running/blocked tasks named by title -- not just numbers. */
function KanbanCounts() {
  const kanban = useStore((s) => s.kanban)
  const active = useStore((s) => s.kanbanActive)
  if (!kanban) return null
  const items: { key: 'running' | 'blocked' | 'todo'; label: string }[] = [
    { key: 'running', label: t('läuft') },
    { key: 'blocked', label: t('blockiert') },
    { key: 'todo', label: t('offen') },
  ]
  const named: { key: 'running' | 'blocked'; label: string; tone: 'primary' | 'warning-foreground' }[] = [
    { key: 'running', label: t('Läuft:'), tone: 'primary' },
    { key: 'blocked', label: t('Blockiert:'), tone: 'warning-foreground' },
  ]
  return (
    <View className="gap-2" testID="heute-kanban">
      <Row>
        <Icon as={ListTodo} size={16} tone="muted-foreground" />
        <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-4 gap-y-1">
          {items.map((x) => (
            <View key={x.key} className="flex-row items-center gap-1">
              <Text className="text-sm font-medium tabular-nums">{kanban[x.key]}</Text>
              <Text className="text-meta text-muted-foreground">{x.label}</Text>
            </View>
          ))}
        </View>
        <Text className="text-meta text-muted-foreground">{t('Aces Aufgaben')}</Text>
      </Row>
      {active && named.some((x) => active[x.key].length) && (
        <View className="gap-1" testID="heute-kanban-active">
          {named.map((x) => active[x.key].length ? (
            <View key={x.key} className="flex-row flex-wrap items-start gap-x-1.5 gap-y-0.5 px-1">
              <Text className="text-meta font-medium text-muted-foreground">{x.label}</Text>
              <Text className="text-meta text-muted-foreground" numberOfLines={2}>{active[x.key].map((it) => it.title).join(' · ')}</Text>
            </View>
          ) : null)}
        </View>
      )}
    </View>
  )
}

/** One active automation (Hermes cron job): purpose (its own name), schedule, next run, whether the last run
 *  failed. A tap opens Settings → Automations to pause, run or delete it. */
function AutomationRow({ item }: { item: Routine }) {
  const manage = useCan('automations.manage')
  const failed = !!item.lastStatus && item.lastStatus !== 'ok'
  const nextRun = item.nextRunAt ? atTime(Date.parse(item.nextRunAt) / 1000) : null
  return (
    <Row onPress={manage ? () => showSettings('automations') : undefined} testID={`heute-automation-${item.id}`}>
      <Icon as={Repeat} size={14} tone="muted-foreground" />
      <View className="min-w-0 flex-1">
        <Text className="text-dense" numberOfLines={1}>{item.purpose}</Text>
        <Text className="text-meta text-muted-foreground" numberOfLines={1}>
          {[scheduleText(item.schedule, t, LOCALE), nextRun && t('nächster Lauf {time}', { time: nextRun })].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {failed && <Text className="text-meta font-medium text-warning-foreground">{t('fehlgeschlagen')}</Text>}
    </Row>
  )
}

/** Every active (enabled, not paused) automation, generic over any Hermes cron job. */
function AutomationsSection() {
  const routines = useStore((s) => s.routines)
  const manage = useCan('automations.manage')
  if (routines === null || (!routines.length && !manage)) return null
  return (
    <View>
      <SectionLabel label={t('Automationen')} count={routines.length} />
      {routines.length ? (
        <View className="gap-2" testID="heute-automations">{routines.map((it) => <AutomationRow key={it.id} item={it} />)}</View>
      ) : (
        <Row onPress={() => showSettings('automations')} testID="heute-automations-new">
          <Icon as={Repeat} size={14} tone="muted-foreground" />
          <Text className="flex-1 text-dense">{t('Lass Ace etwas regelmäßig erledigen')}</Text>
        </Row>
      )}
    </View>
  )
}


function HeuteRoot() {
  const sessions = useStore((s) => s.sessions)
  const openCount = useStore((s) => s.inbox.open.length)
  const quickItems = useStore((s) => s.quick.items)
  const running = useMemo(() => Object.values(sessions).filter((s) => s.column === 'doing'), [sessions])
  const routines = useMemo(() => routinesToday(quickItems), [quickItems])

  return (
    <View className={SECTION_GAP} testID="heute-view">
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

      <AutomationsSection />
    </View>
  )
}

export const Heute = HeuteRoot
