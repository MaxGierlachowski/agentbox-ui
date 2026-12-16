// Snooze a board card (ADR 0026) or a Chat-tab entry (ADR 0027), like Gmail: quick picks (later today, tomorrow, later this week, next week)
// or a date and time of your own, in the device's time zone. Wide layout: the picks are a menu (right click
// on a card, the clock in the thread header; a native menu in the desktop app), "Pick date & time" opens a
// small dialog. Phone: one bottom sheet with the picks and the platform's own date picker.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Pressable, View } from 'react-native'
import { AlarmClock, AlarmClockOff, CalendarClock, ChevronRight } from 'lucide-react-native'
import { snoozePicks, type SnoozePickId } from '@shared/snooze'
import type { Session } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { DIALOG, DialogHeader, OVERLAY } from '@/components/ui/dialog'
import { DateTimeField } from './DateTimeField'
import { isQuick, setPrefs, snooze, unsnooze, useStore } from '@/lib/store'
import { openMenu, type MenuItem } from '@/lib/menu'
import { isWide, useLayer } from '@/lib/nav'
import { useKeydown, isWebDesktop as D } from '@/lib/web-input'
import { atTime, pickTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { shadow } from '@/lib/shadow'

const PICK_LABEL: Record<SnoozePickId, string> = { later: 'Später heute', tomorrow: 'Morgen', week: 'Später diese Woche', 'next-week': 'Nächste Woche' }
export const pickLabel = (id: SnoozePickId) => t(PICK_LABEL[id])

// ---------- the open picker (one at a time, mounted once in the root layout) ----------
type Open = { id: string; snoozedUntil?: number; custom: boolean; quick: boolean } | null
let open: Open = null
const listeners = new Set<() => void>()
const setOpen = (o: Open) => { open = o; listeners.forEach((l) => l()) }
const useOpen = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => open)

/** Phone: the sheet with every option. Wide: straight to the date & time dialog (`custom`). */
export const openSnooze = (s: Pick<Session, 'id' | 'snoozedUntil'>, custom = false) => setOpen({ id: s.id, snoozedUntil: s.snoozedUntil, custom, quick: isQuick(s.id) })

/** The menu items for a card (context menu, the thread header's clock): a heading, the picks, own time, end. */
export function snoozeItems(s: Pick<Session, 'snoozedUntil'>, now = new Date()): MenuItem[] {
  return [
    { id: 'snooze:header', text: s.snoozedUntil ? t('Gesnoozt bis {when}', { when: atTime(s.snoozedUntil) }) : t('Snoozen bis …'), header: true },
    ...snoozePicks(now).map((p) => ({ id: `snooze:${p.id}`, text: pickLabel(p.id), hint: pickTime(p.at.getTime() / 1000) })),
    { id: 'snooze:custom', text: t('Datum & Uhrzeit wählen …') },
    ...(s.snoozedUntil ? [{ id: 'snooze:end', text: t('Snooze beenden') }] : []),
  ]
}

/** Runs a picked menu item of snoozeItems(); false when the id is none of them. */
export function onSnoozeItem(s: Pick<Session, 'id' | 'snoozedUntil'>, id: string) {
  if (!id.startsWith('snooze:')) return false
  const what = id.slice(7)
  if (what === 'custom') openSnooze(s, true)
  else if (what === 'end') unsnooze(s.id)
  else {
    const pick = snoozePicks(new Date()).find((p) => p.id === what)
    if (pick) snooze(s.id, pick.at)
  }
  return true
}

/** Wide: the menu under a button (thread header); phone: the sheet. */
export function snoozeFrom(s: Pick<Session, 'id' | 'snoozedUntil'>, at?: { x: number; y: number; align?: 'left' | 'right' }) {
  if (!isWide() || !at) { openSnooze(s); return }
  openMenu(snoozeItems(s), at, (id) => onSnoozeItem(s, id))
}

// ---------- the panel ----------
const defaultCustom = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0)

function CustomPicker({ quick, onPick, onCancel }: { quick: boolean; onPick: (d: Date) => void; onCancel: () => void }) {
  const [min] = useState(() => new Date())
  const [value, setValue] = useState(() => defaultCustom(min))
  const ok = value.getTime() > Date.now() + 60_000
  return (
    <View className="gap-3">
      <DateTimeField value={value} onChange={setValue} min={min} />
      <Text className={cn('text-xs', ok ? 'text-muted-foreground' : 'text-destructive')} testID="snooze-custom-when">
        {ok ? t(quick ? 'Zurück im Chat: {when}' : 'Zurück aufs Board: {when}', { when: atTime(value.getTime() / 1000) }) : t('Der Zeitpunkt liegt in der Vergangenheit.')}
      </Text>
      <View className="flex-row justify-end gap-2">
        <Button variant="ghost" onPress={onCancel}><Text>{t('Abbrechen')}</Text></Button>
        <Button disabled={!ok} onPress={() => onPick(value)} testID="snooze-confirm"><Icon as={AlarmClock} size={D ? 14 : 18} tone="primary-foreground" /><Text>{t('Snoozen')}</Text></Button>
      </View>
    </View>
  )
}

function Row({ icon, label, hint, onPress, testID, chevron }: { icon: typeof AlarmClock; label: string; hint?: string; onPress: () => void; testID?: string; chevron?: boolean }) {
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button" className={cn('flex-row items-center gap-3 rounded-lg px-2 active:bg-accent web:hover:bg-accent', D ? 'h-9' : 'min-h-12')}>
      <Icon as={icon} size={D ? 16 : 18} tone="muted-foreground" />
      <Text className={cn('flex-1', D ? 'text-sm' : 'text-touch')}>{label}</Text>
      {!!hint && <Text className={cn('tabular-nums text-muted-foreground', D ? 'text-xs' : 'text-dense')}>{hint}</Text>}
      {chevron && <Icon as={ChevronRight} size={16} tone="muted-foreground" />}
    </Pressable>
  )
}

function SnoozePanel({ target, onClose }: { target: NonNullable<Open>; onClose: () => void }) {
  const [custom, setCustom] = useState(target.custom)
  const [now] = useState(() => new Date())
  const done = (d: Date) => { onClose(); snooze(target.id, d) }
  if (custom) return <CustomPicker quick={target.quick} onPick={done} onCancel={() => (target.custom ? onClose() : setCustom(false))} />
  return (
    <View className="gap-0.5">
      {snoozePicks(now).map((p) => <Row key={p.id} icon={AlarmClock} label={pickLabel(p.id)} hint={pickTime(p.at.getTime() / 1000)} onPress={() => done(p.at)} testID={`snooze-pick-${p.id}`} />)}
      <Row icon={CalendarClock} label={t('Datum & Uhrzeit wählen')} onPress={() => setCustom(true)} testID="snooze-custom" chevron />
      {!!target.snoozedUntil && <Row icon={AlarmClockOff} label={t('Snooze beenden')} onPress={() => { onClose(); unsnooze(target.id) }} testID="snooze-end" />}
    </View>
  )
}

/** Mounted once (app/_layout.tsx): the sheet on a phone, the dialog in the wide layout. */
export function SnoozeHost() {
  const target = useOpen()
  const close = () => setOpen(null)
  const wide = isWide()
  useLayer(!!target && wide)
  useKeydown((e) => { if (target && wide && e.key === 'Escape') { e.preventDefault(); close() } })
  // A new target (another card) starts over.
  const [key, setKey] = useState(0)
  useEffect(() => { if (target) setKey((k) => k + 1) }, [target])
  const title = target?.snoozedUntil ? t('Gesnoozt bis {when}', { when: atTime(target.snoozedUntil) }) : t('Snoozen bis …')
  if (!wide) {
    return (
      <BottomSheet open={!!target} onClose={close}>
        <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</Text>
        {target && <SnoozePanel key={key} target={target} onClose={close} />}
      </BottomSheet>
    )
  }
  if (!target) return null
  return (
    <View className="absolute inset-0 z-50 items-center justify-center" testID="snooze-dialog">
      <Pressable {...({ dataSet: { hkAnim: 'overlay' } } as object)} className={OVERLAY} onPress={close} accessibilityRole="none" />
      <View {...({ dataSet: { hkAnim: 'dialog' } } as object)} className={cn(DIALOG, 'w-[340px] max-w-full')} style={shadow('lg')}>
        <DialogHeader title={t('Datum & Uhrzeit wählen')} subtitle={target.quick ? t('Die Nachricht verschwindet bis dahin aus dem Chat.') : t('Die Karte verschwindet bis dahin vom Board.')} onClose={close} />
        <View className="p-4 pt-3"><SnoozePanel key={key} target={target} onClose={close} /></View>
      </View>
    </View>
  )
}

/** On a card or feed entry: until when it sleeps (filter on), or that it is back. */
export function SnoozeBadge({ s, testID }: { s: Pick<Session, 'snoozedUntil' | 'returnedAt'>; testID?: string }) {
  if (!s.snoozedUntil && !s.returnedAt) return null
  const back = !s.snoozedUntil
  return (
    <Badge variant={back ? 'info' : 'muted'} size="sm" className="self-start" testID={testID ?? (back ? 'card-returned' : 'card-snoozed')}>
      <Icon as={AlarmClock} size={D ? 12 : 13} tone={back ? 'info-foreground' : 'muted-foreground'} />
      <Text>{back ? t('Wieder da') : t('bis {when}', { when: atTime(s.snoozedUntil!) })}</Text>
    </Badge>
  )
}

/** The board's filter (ADR 0026), or the Chat tab's (`chat`, ADR 0027): snoozed ones shown or not, per device; off by default. */
export function SnoozedFilter({ count, compact, chat }: { count: number; compact?: boolean; chat?: boolean }) {
  const pref = chat ? 'showQuickSnoozed' : 'showSnoozed'
  const on = useStore((s) => s[pref])
  const [show, hide] = chat ? [t('Geplante zeigen'), t('Geplante ausblenden')] : [t('Geplante Karten zeigen'), t('Geplante Karten ausblenden')]
  return (
    <Button
      variant={on ? 'secondary' : 'ghost'}
      size="sm"
      onPress={() => setPrefs({ [pref]: !on })}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      accessibilityLabel={show}
      testID={chat ? 'quick-snoozed-filter' : 'board-snoozed-filter'}
      {...(D ? ({ dataSet: { tip: on ? hide : show } } as object) : {})}
    >
      <Icon as={on ? AlarmClock : AlarmClockOff} size={D ? 14 : 18} tone={on ? 'foreground' : 'muted-foreground'} />
      {!compact && <Text className={cn(!on && 'text-muted-foreground')}>{t('Geplant')}</Text>}
      <Text className={cn('tabular-nums', on ? 'text-foreground' : 'text-muted-foreground')}>{count}</Text>
    </Button>
  )
}
