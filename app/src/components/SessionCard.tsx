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
import { LimitBadge } from './LimitIndicator'
import { SnoozeBadge } from './snooze/Snooze'
import { ArchivedBadge } from './archive/Archive'
import { CardLabel } from './places/Places'
import { STEP } from '@/proto/steps'
import type { StepId } from '@/proto/state'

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
export const SessionCard = memo(function SessionCard({ s, onPress, onLongPress }: { s: Session; onPress: () => void; onLongPress?: () => void }) {
  const pending = s.pending?.[0]
  const active = s.agents?.filter((a) => !a.archived && a.rel !== 'watches') ?? []
  const SourceIcon = sourceIcon(s.source)
  const setup = s.id.startsWith('setup-') ? STEP[s.id.slice(6) as StepId] : null
  return (
    <CardShell onPress={onPress} onLongPress={onLongPress} className={cn('gap-2', pending && (D ? 'border-l-2 border-l-warning' : 'border-l-[3px] border-l-warning'), s.archivedAt && 'opacity-60')}>
      <View className={cn('flex-row items-start', D ? 'gap-2' : 'gap-2.5')}>
        <StatusDot column={s.column} running={s.running} pending={!!pending} className={D ? 'mt-[5px]' : 'mt-1.5'} />
        <Text className={cn('min-w-0 flex-1 font-medium', D ? 'text-dense leading-[18px]' : 'text-touch leading-snug')} numberOfLines={2}>{s.title || t('Ohne Titel')}</Text>
      </View>
      <CardLabel id={s.label} />
      {pending ? (
        <View className="flex-row items-start gap-1.5 rounded-md bg-warning/10 px-2 py-1.5">
          <Icon as={pending.kind === 'approval' ? ShieldAlert : CircleHelp} size={D ? 14 : 15} tone="warning-foreground" style={{ marginTop: 1 }} />
          <Text className={cn('flex-1 text-warning-foreground', D ? 'text-xs leading-4' : 'text-dense')} numberOfLines={2}>
            {pending.kind === 'approval' ? t('Freigabe: ') : t('Rückfrage: ')}
            {pending.kind === 'approval' ? pending.description || pending.command : pending.question}
          </Text>
        </View>
      ) : s.limit ? (
        <LimitBadge limit={s.limit} dense={D} />
      ) : s.activity ? (
        <Text className={cn('text-muted-foreground', D ? 'text-xs leading-4' : 'text-dense', s.running && 'text-foreground/80')} numberOfLines={2}>{activityText(s.activity.replace(/^💬\s*/, ''), t)}</Text>
      ) : null}
      {active.length > 0 && (
        <View className="flex-row flex-wrap items-center gap-1">
          {active.slice(0, 3).map((a) => <AgentChip key={a.id} a={a} />)}
          {active.length > 3 && <Text className="text-meta text-muted-foreground">+{active.length - 3}</Text>}
        </View>
      )}
      {!!s.initialPrompt && s.initialPrompt !== s.title && !pending && (
        <Text className={cn('text-muted-foreground/70', D ? 'text-[11.5px]' : 'text-xs')} numberOfLines={1}>„{s.initialPrompt}“</Text>
      )}
      <SnoozeBadge s={s} />
      {/* Archived (ADR 0028, the board's filter on): dimmed, marked, and on a phone "Restore" right here. */}
      <ArchivedBadge s={s} />
      {/* A draft pinned to a model (new-chat picker): the model it will start with, on its own line (cards are narrow). */}
      {s.draft && !!s.model && (
        <View className="flex-row items-center gap-1" accessibilityLabel={`${t('Modell')}: ${s.model}`}>
          <Icon as={Cpu} size={ICON} tone="muted-foreground" />
          <Text className={cn(META, 'shrink')} numberOfLines={1} testID="draft-model">{s.model}</Text>
        </View>
      )}
      {setup ? (
        <View className="flex-row items-center gap-1.5">
          <Icon as={setup.icon} size={ICON} tone="primary" /><Text className={cn(META, 'text-primary')}>Set up</Text>
          <Text className={cn(META, 'ml-auto')}>{s.column === 'done' ? 'Done' : `About ${setup.minutes} min`}</Text>
        </View>
      ) : <View className="flex-row items-center gap-2">
        <View className="flex-row items-center gap-1"><Icon as={SourceIcon} size={ICON} tone="muted-foreground" /><Text className={META}>{chatSourceLabel(s.source)}</Text></View>
        {s.test && <View className="flex-row items-center gap-0.5"><Icon as={FlaskConical} size={ICON} tone="warning-foreground" /><Text className={cn(META, 'text-warning-foreground')}>Test</Text></View>}
        {s.draft && <Text className="rounded border border-border px-1 text-[10px] uppercase tracking-wide text-muted-foreground">{t('Entwurf')}</Text>}
        {s.override && <Icon as={Pin} size={ICON} tone="primary" accessibilityLabel={t('Manuell verschoben')} />}
        <View className="ml-auto flex-row items-center gap-2">
          {s.messageCount > 0 && <View className="flex-row items-center gap-0.5"><Icon as={MessageSquare} size={ICON} tone="muted-foreground" /><Text className={cn(META, 'tabular-nums')}>{s.messageCount}</Text></View>}
          <Text className={cn(META, 'tabular-nums')}>{relTime(s.updatedAt)}</Text>
        </View>
      </View>}
    </CardShell>
  )
})
