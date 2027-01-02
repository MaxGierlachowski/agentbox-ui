import { useCarMode } from '@/lib/car-mode'
import { Ellipsis } from 'lucide-react-native'
import { usePage } from './ui/page'
import { Button } from './ui/button'
import { memo } from 'react'
import { View } from 'react-native'
import { CircleHelp, Cpu, FlaskConical, MessageSquare, Pin, ShieldAlert } from 'lucide-react-native'
import type { AgentChip as AgentChipData, Session } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { CardShell } from '@/components/ui/card'
import { AGENT_STATE, StatusDot, chatSourceLabel, sourceIcon } from './status'
import { activityText } from '@/lib/tool-label'
import { cn } from '@/lib/utils'
import { relTime, t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { agentIcon } from '@/lib/agents'
import { modelName } from '@/lib/models'
import { LimitBadge } from './LimitIndicator'
import { SnoozeBadge } from './snooze/Snooze'
import { ArchivedBadge } from './archive/Archive'
import { CardLabel } from './places/Places'
import { AsksLine } from './boxes/CardQuestions'
import { CardAvatar } from './people/CardPeople'
import { useSeveralPeople } from '@/lib/me'

// Desktop: the web UI's card density (13 px title, 12 px text, 11 px meta); phones: a size up for touch.
const ICON = D ? 12 : 13
const META = D ? 'text-meta text-muted-foreground' : 'text-xs text-muted-foreground'

function AgentChip({ a }: { a: AgentChipData }) {
  const st = AGENT_STATE[a.state] || AGENT_STATE.unknown
  return (
    <View testID={`agent-chip-${a.provider || 'agent'}`} className={cn('max-w-full flex-row items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-0.5', a.archived && 'opacity-50')}>
      <Icon as={agentIcon(a)} size={12} tone="muted-foreground" />
      <View className={cn('h-1.5 w-1.5 rounded-full', st.dot)} />
      <Text className={cn('shrink text-meta text-muted-foreground', st.text)} numberOfLines={1}>{a.title || a.id.slice(0, 8)}</Text>
    </View>
  )
}

/** One chat as a card (web: board/SessionCard.tsx). */
export const SessionCard = memo(function SessionCard({ s, onPress, onLongPress, onMenu }: { s: Session; onPress: () => void; onLongPress?: () => void; onMenu?: (x: number, y: number) => void }) {
  const pending = s.pending?.[0]
  const active = s.agents?.filter((a) => !a.archived && a.rel !== 'watches') ?? []
  const SourceIcon = sourceIcon(s.source)
  const several = useSeveralPeople()
  const car = useCarMode()
  const { width } = usePage()
  const stacked = width < 720 || width >= 1200
  if (car) return (
    <View className="flex-row items-center rounded-xl border border-border bg-card">
      <CardShell className="min-h-[112px] min-w-0 flex-1 gap-3 rounded-xl border-0 px-5 py-4" onPress={onPress} onLongPress={onLongPress}>
        <View className={cn('gap-2', !stacked && 'flex-row items-center')}>
          <Text className={cn('text-[22px] font-semibold tracking-tight', !stacked && 'min-w-0 flex-1')} numberOfLines={2}>{s.title || t('Ohne Titel')}</Text>
          <View className="flex-row items-center gap-2">
            <CardAvatar s={s} />
            {s.override && <Icon as={Pin} size={16} tone="primary" />}
            <Icon as={SourceIcon} size={18} tone="muted-foreground" />
            <Text className={META}>{chatSourceLabel(s.source)} · {relTime(s.updatedAt)}</Text>
          </View>
        </View>
        {pending ? <View className="flex-row items-center gap-2">
          <Icon as={pending.kind === 'approval' ? ShieldAlert : CircleHelp} tone="warning-foreground" />
          <Text className="font-medium text-warning-foreground">{pending.kind === 'approval' ? t('Freigabe nötig') : t('Rückfrage von Ace')}</Text>
        </View> : s.limit ? <LimitBadge limit={s.limit} dense={false} /> :
          <Text className="text-muted-foreground" numberOfLines={1}>{s.draft ? [t('Entwurf'), s.model && modelName(s.model)].filter(Boolean).join(' · ') : activityText(s.activity || s.initialPrompt || '', t)}</Text>}
        <CardLabel id={s.label} />
        {active.length > 0 && <View className="flex-row flex-wrap gap-2">{active.slice(0, 3).map((agent) => <AgentChip key={agent.id} a={agent} />)}</View>}
        <SnoozeBadge s={s} />
        <ArchivedBadge s={s} />
      </CardShell>
      {onMenu && <Button variant="ghost" size="icon" className="mr-2" accessibilityLabel={t('Mehr')} onPress={(event) => onMenu(event.nativeEvent.pageX, event.nativeEvent.pageY)}><Icon as={Ellipsis} /></Button>}
    </View>
  )
  return (
    <CardShell onPress={onPress} onLongPress={onLongPress} className={cn(D ? 'gap-2.5' : 'gap-3', pending && (D ? 'border-l-2 border-l-warning' : 'border-l-[3px] border-l-warning'), s.archivedAt && 'opacity-60')}>
      <View className={cn('flex-row items-start', D ? 'gap-2' : 'gap-2.5')}>
        <StatusDot column={s.column} running={s.running} pending={!!pending} className={D ? 'mt-[5px]' : 'mt-1.5'} />
        <Text className={cn('min-w-0 flex-1 text-touch font-semibold', D ? 'leading-5' : 'leading-snug')} numberOfLines={2}>{s.title || t('Ohne Titel')}</Text>
      </View>
      <CardLabel id={s.label} />
      {pending ? (
        <View className="flex-row items-start gap-1.5 rounded-md bg-warning/10 px-2 py-1.5">
          <Icon as={pending.kind === 'approval' ? ShieldAlert : CircleHelp} size={D ? 14 : 15} tone="warning-foreground" style={{ marginTop: 1 }} />
          <Text className={cn('flex-1 text-warning-foreground', D ? 'text-[13.5px] leading-[19px]' : 'text-dense')} numberOfLines={2}>
            {pending.kind === 'approval' ? t('Freigabe: ') : t('Rückfrage: ')}
            {pending.kind === 'approval' ? pending.description || pending.command : pending.question}
          </Text>
        </View>
      ) : s.limit ? (
        <LimitBadge limit={s.limit} dense={D} />
      ) : s.asks ? (
        <AsksLine asks={s.asks} />
      ) : s.activity ? (
        <Text className={cn('text-muted-foreground', D ? 'text-[13.5px] leading-[19px]' : 'text-dense', s.running && 'text-foreground/80')} numberOfLines={2}>{activityText(s.activity.replace(/^💬\s*/, ''), t)}</Text>
      ) : null}
      {active.length > 0 && (
        <View className="flex-row flex-wrap items-center gap-1">
          {active.slice(0, 3).map((a) => <AgentChip key={a.id} a={a} />)}
          {active.length > 3 && <Text className="text-meta text-muted-foreground">+{active.length - 3}</Text>}
        </View>
      )}
      {!!s.initialPrompt && s.initialPrompt !== s.title && !pending && (
        <Text className={cn('text-muted-foreground', D ? 'text-meta' : 'text-xs')} numberOfLines={1}>„{s.initialPrompt}“</Text>
      )}
      <SnoozeBadge s={s} />
      {/* Archived (ADR 0028, the board's filter on): dimmed, marked, and on a phone "Restore" right here. */}
      <ArchivedBadge s={s} />
      {/* A draft pinned to a model (new-chat picker): the model it will start with, on its own line (cards are narrow). */}
      {s.draft && !!s.model && (
        <View className="flex-row items-center gap-1" accessibilityLabel={`${t('Modell')}: ${modelName(s.model)}`}>
          <Icon as={Cpu} size={ICON} tone="muted-foreground" />
          <Text className={cn(META, 'shrink')} numberOfLines={1} testID="draft-model">{modelName(s.model)}</Text>
        </View>
      )}
      <View className="flex-row items-center gap-2">
        {/* With a circle at the end the source gives way in a narrow column. */}
        <View className={cn('flex-row items-center gap-1', several && 'min-w-0 shrink')}><Icon as={SourceIcon} size={ICON} tone="muted-foreground" /><Text className={cn(META, several && 'shrink')} numberOfLines={several ? 1 : undefined}>{chatSourceLabel(s.source)}</Text></View>
        {s.test && <View className="flex-row items-center gap-0.5"><Icon as={FlaskConical} size={ICON} tone="warning-foreground" /><Text className={cn(META, 'text-warning-foreground')}>Test</Text></View>}
        {s.draft && <Text className="rounded border border-border px-1 text-[10px] uppercase tracking-wide text-muted-foreground">{t('Entwurf')}</Text>}
        {s.override && <Icon as={Pin} size={ICON} tone="primary" accessibilityLabel={t('Manuell verschoben')} />}
        <View className="ml-auto flex-row items-center gap-2">
          {s.messageCount > 0 && <View className="flex-row items-center gap-0.5"><Icon as={MessageSquare} size={ICON} tone="muted-foreground" /><Text className={cn(META, 'tabular-nums')}>{s.messageCount}</Text></View>}
          <Text className={cn(META, 'tabular-nums')}>{relTime(s.updatedAt)}</Text>
          <CardAvatar s={s} />
        </View>
      </View>
    </CardShell>
  )
})
