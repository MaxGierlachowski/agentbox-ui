// Archive on the board (ADR 0028) and in the Chat tab (ADR 0026): the filter "Archived" (per device, off by
// default), "Archive all" in Done's header, the badge of an archived card, and the long-press sheet on a phone
// (snooze, unsnooze, archive / restore) for cards and feed entries alike. The Hermes session always stays.
import { useSyncExternalStore } from 'react'
import { Pressable, View } from 'react-native'
import { AlarmClock, AlarmClockOff, Archive, ArchiveRestore, UserRound } from 'lucide-react-native'
import type { Session } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { openSnooze } from '@/components/snooze/Snooze'
import { archiveCard, archiveCards, isQuick, setPrefs, unsnooze, useStore } from '@/lib/store'
import { atTime, t } from '@/lib/i18n'
import { canChangeCard, useCardRights, useMe, useSeveralPeople } from '@/lib/me'
import { openCardPeople } from '@/components/people/CardPeople'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'

/** The board's filter (ADR 0028), or the Chat tab's (`chat`, ADR 0026): archived ones shown (dimmed) or not; off by default. */
export function ArchivedFilter({ count, compact, chat }: { count: number; compact?: boolean; chat?: boolean }) {
  const pref = chat ? 'showArchived' : 'showBoardArchived'
  const on = useStore((s) => s[pref])
  const [show, hide] = chat ? [t('Archivierte zeigen'), t('Archivierte ausblenden')] : [t('Archivierte Karten zeigen'), t('Archivierte Karten ausblenden')]
  return (
    <Button
      variant={on ? 'secondary' : 'ghost'}
      size="sm"
      onPress={() => setPrefs({ [pref]: !on })}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      accessibilityLabel={show}
      testID={chat ? 'quick-archived-filter' : 'board-archived-filter'}
      {...(D ? ({ dataSet: { tip: on ? hide : show } } as object) : {})}
    >
      <Icon as={Archive} size={D ? 14 : 18} tone={on ? 'foreground' : 'muted-foreground'} />
      {!compact && <Text className={cn(!on && 'text-muted-foreground')}>{t('Archiviert')}</Text>}
      <Text className={cn('tabular-nums', on ? 'text-foreground' : 'text-muted-foreground')}>{count}</Text>
    </Button>
  )
}

/** Done's header: archives the cards shown there in one call; the toast undoes it (no confirmation). */
/** … of them those I may archive. */
export function ArchiveAllButton({ cards: shown, className }: { cards: Session[]; className?: string }) {
  const me = useMe()
  const cards = shown.filter((s) => canChangeCard(s, me))
  if (!cards.length) return null
  const label = t('Alle {n} Karten in Done archivieren', { n: cards.length })
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      onPress={() => archiveCards(cards.map((s) => s.id))}
      accessibilityLabel={label}
      testID="archive-done"
      {...(D ? ({ dataSet: { tip: label } } as object) : {})}
    >
      <Icon as={Archive} size={D ? 14 : 16} tone="muted-foreground" style={{ flexShrink: 0 }} />
      <Text className="shrink text-muted-foreground" numberOfLines={1}>{t('Alle archivieren')}</Text>
      <Text className="tabular-nums text-muted-foreground">{cards.length}</Text>
    </Button>
  )
}

/** On an archived card (filter on): the mark, and on a phone the way back right on it (the desktop has it on hover). */
export function ArchivedBadge({ s }: { s: Pick<Session, 'id' | 'archivedAt' | 'createdBy' | 'assignee'> }) {
  const { change } = useCardRights(s)
  if (!s.archivedAt) return null
  return (
    <View className="flex-row items-center gap-2">
      <Badge variant="muted" size="sm" className="self-start" testID="card-archived"><Icon as={Archive} size={D ? 12 : 13} tone="muted-foreground" /><Text>{t('Archiviert')}</Text></Badge>
      {!D && change && (
        <Button variant="ghost" size="sm" className="-my-3 ml-auto" onPress={() => archiveCard(s.id, false)} testID={`restore-${s.id}`}>
          <Icon as={ArchiveRestore} size={16} tone="muted-foreground" /><Text className="text-dense">{t('Wiederherstellen')}</Text>
        </Button>
      )}
    </View>
  )
}

// ---------- the long-press sheet (phone): one at a time, mounted once in the root layout ----------
type Target = Pick<Session, 'id' | 'title' | 'snoozedUntil' | 'archivedAt' | 'createdBy' | 'assignee'> & { label?: string }
let target: Target | null = null
const listeners = new Set<() => void>()
const setTarget = (x: Target | null) => { target = x; listeners.forEach((l) => l()) }

/** Long press on a board card or a feed entry (phone): snooze, unsnooze, archive or restore. */
export const openItemActions = (s: Target) => setTarget(s)

function Action({ icon, label, hint, onPress, testID }: { icon: typeof Archive; label: string; hint?: string; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button" className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent">
      <Icon as={icon} size={18} tone="muted-foreground" />
      <Text className="flex-1 text-touch">{label}</Text>
      {!!hint && <Text className="text-dense tabular-nums text-muted-foreground">{hint}</Text>}
    </Pressable>
  )
}

export function ItemActionsHost() {
  const item = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => target)
  const close = () => setTarget(null)
  // Test ids as before for the Chat tab (quick-action-…), card-action-… on the board.
  const id = (what: string) => `${item && isQuick(item.id) ? 'quick' : 'card'}-action-${what}`
  const archived = !!item?.archivedAt
  const snoozed = !!item?.snoozedUntil
  const several = useSeveralPeople()
  const { change } = useCardRights(item ?? undefined)
  return (
    <BottomSheet open={!!item} onClose={close}>
      {item && (
        <>
          <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground" numberOfLines={1}>{item.label || item.title || t('Ohne Titel')}</Text>
          {/* The snooze sheet with its picks, after this one has closed (one sheet at a time). */}
          {change && <Action icon={AlarmClock} label={snoozed ? t('Neu planen') : t('Snoozen bis …')} hint={snoozed ? atTime(item.snoozedUntil!) : undefined} onPress={() => { close(); setTimeout(() => openSnooze(item), 300) }} testID={id('snooze')} />}
          {change && snoozed && <Action icon={AlarmClockOff} label={t('Aufwecken')} onPress={() => { close(); unsnooze(item.id) }} testID={id('unsnooze')} />}
          {change && <Action icon={archived ? ArchiveRestore : Archive} label={archived ? t('Wiederherstellen') : t('Archivieren')} onPress={() => { close(); archiveCard(item.id, !archived) }} testID={id('archive')} />}
          {several && <Action icon={UserRound} label={t('Zuständig und Verlauf')} onPress={() => { close(); setTimeout(() => openCardPeople(item.id), 300) }} testID={id('people')} />}
        </>
      )}
    </BottomSheet>
  )
}
