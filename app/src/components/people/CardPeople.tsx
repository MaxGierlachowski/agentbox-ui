// Who created a card and who is in charge of it (several people on the box only): the circle on the card, the button in
// the chat's header, and the panel behind it with "in charge" and the card's history. One panel, a sheet on a phone and
// a dialog in the wide layout, mounted once in app/_layout.tsx.
import { useRef, useState, useSyncExternalStore, type ComponentRef } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Check, ChevronRight, UserRound, UserRoundPlus } from 'lucide-react-native'
import type { CardHistory, Session } from '@shared/types'
import { BottomSheet, SheetTitle } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import { DIALOG, DialogHeader, OVERLAY } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useCardHistory, useHistoryText } from '@/lib/card-history'
import { haptic } from '@/lib/haptics'
import { atTime, t } from '@/lib/i18n'
import { useCardRights, useMe, useSeveralPeople } from '@/lib/me'
import { isWide, useLayer } from '@/lib/nav'
import { useCardPeopleText, usePeople, usePerson } from '@/lib/people'
import { shadow } from '@/lib/shadow'
import { assignCard, sessionOf, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { useChatPad } from '@/components/ui/page'
import { isWebDesktop as D, useKeyboardInside, useKeydown } from '@/lib/web-input'
import { PersonAvatar } from './PersonAvatar'

/** On a card: the circle of whoever is in charge, with both names for the pointer and the screen reader. */
export function CardAvatar({ s }: { s: Session }) {
  const several = useSeveralPeople()
  const assignee = usePerson(several ? s.assignee : null)
  const text = useCardPeopleText(s)
  return assignee ? <PersonAvatar person={assignee} size={D ? 18 : 20} label={text} testID="card-person" /> : null
}

/** Under the title of an open chat: "Erstellt von Mara, zuständig Nele". */
export function PeopleLine({ s }: { s: Session }) {
  const text = useCardPeopleText(s)
  return text ? <Text className="pl-4 text-xs text-muted-foreground" numberOfLines={1} testID="thread-people">{text}</Text> : null
}

/** Phone: a line of its own under the chat's header, where a button would leave the title no room. Opens the panel. */
export function PeopleBar({ s }: { s: Session }) {
  const several = useSeveralPeople()
  const assignee = usePerson(several ? s.assignee : null)
  const text = useCardPeopleText(s) || t('Zuständig und Verlauf')
  // Touch: on the chat's edge (PHONE_EDGE on a phone), like the header above and the messages below.
  const pad = useChatPad()
  if (!several) return null
  return (
    <Pressable onPress={() => openCardPeople(s.id)} accessibilityRole="button" hitSlop={6} className={cn('h-9 flex-row items-center gap-2 border-b border-border active:bg-accent', D && 'px-4')} style={D ? undefined : { paddingHorizontal: pad }} testID="thread-person">
      {assignee ? <PersonAvatar person={assignee} size={18} label="" /> : <Icon as={UserRound} size={16} tone="muted-foreground" />}
      <Text className="flex-1 text-xs text-muted-foreground" numberOfLines={1}>{text}</Text>
      <Icon as={ChevronRight} size={14} tone="muted-foreground" />
    </Pressable>
  )
}

/** Beside the board, in the chat's header: opens the panel. */
export function PeopleButton({ s }: { s: Session }) {
  const several = useSeveralPeople()
  const assignee = usePerson(several ? s.assignee : null)
  if (!several) return null
  const label = t('Zuständig und Verlauf')
  return (
    <Button variant="ghost" size="icon-sm" onPress={() => openCardPeople(s.id)} accessibilityLabel={label} testID="thread-person" {...({ dataSet: { tip: label } } as object)}>
      {assignee ? <PersonAvatar person={assignee} size={20} label="" /> : <Icon as={UserRound} size={16} />}
    </Button>
  )
}

let openId: string | null = null
const listeners = new Set<() => void>()
const setOpenId = (id: string | null) => { openId = id; listeners.forEach((l) => l()) }
export const openCardPeople = (id: string) => setOpenId(id)

function Option({ label, checked, person, onPress, disabled, testID }: { label: string; checked: boolean; person?: { name: string; color: Parameters<typeof PersonAvatar>[0]['person']['color'] }; onPress: () => void; disabled: boolean; testID: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" aria-checked={checked} accessibilityLabel={label} testID={testID}
      className={cn('flex-row items-center gap-2.5 rounded-lg px-2 active:bg-accent web:transition-colors web:hover:bg-accent', D ? 'h-9' : 'min-h-12', disabled && 'opacity-60')}>
      {person ? <PersonAvatar person={person} size={24} label="" /> : <View className="h-6 w-6 items-center justify-center rounded-full border border-dashed border-border"><Icon as={UserRound} size={13} tone="muted-foreground" /></View>}
      <Text className={cn('flex-1', D ? 'text-sm' : 'text-touch')} numberOfLines={1}>{label}</Text>
      {checked && <Icon as={Check} size={16} tone="primary" />}
    </Pressable>
  )
}

/** In charge: everybody to choose from, a card nobody has to take, or just who it is. */
function InCharge({ s }: { s: Session }) {
  const me = useMe()
  const people = usePeople()
  const assignee = usePerson(s.assignee)
  const rights = useCardRights(s)
  const [busy, setBusy] = useState(false)
  const assign = async (id: string | null) => {
    if (id === (s.assignee ?? null)) return
    haptic('select')
    setBusy(true)
    await assignCard(s.id, id)
    setBusy(false)
  }
  if (rights.assign) {
    const list = Object.values(people).filter((p) => !p.gone || p.id === s.assignee)
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel={t('Zuständig')}>
        {list.map((p) => <Option key={p.id} person={p} label={p.id === me?.id ? t('{name} (du)', { name: p.name }) : p.name} checked={p.id === s.assignee} disabled={busy} onPress={() => assign(p.id)} testID={`assign-${p.id}`} />)}
        <Option label={t('Niemand')} checked={!s.assignee} disabled={busy} onPress={() => assign(null)} testID="assign-nobody" />
      </View>
    )
  }
  if (rights.take && me && !s.assignee) {
    return (
      <Button size={D ? 'sm' : 'default'} variant="outline" className="mx-2 self-start" disabled={busy} onPress={() => assign(me.id)} testID="assign-take">
        <Icon as={UserRoundPlus} size={16} /><Text>{t('Karte übernehmen')}</Text>
      </Button>
    )
  }
  return (
    <View className="flex-row items-center gap-2.5 px-2 py-1">
      {assignee && <PersonAvatar person={assignee} size={24} label="" />}
      <Text className={D ? 'text-sm' : 'text-touch'}>{assignee?.name ?? t('Niemand')}</Text>
    </View>
  )
}

function HistoryLine({ entry }: { entry: CardHistory }) {
  const text = useHistoryText(entry)
  const person = usePerson(entry.by.kind === 'person' ? entry.by.id : null)
  return (
    <View className="flex-row items-start gap-2.5 px-2 py-1.5" testID="card-history-entry">
      {person ? <PersonAvatar person={person} size={20} label="" /> : <View className="h-5 w-5 items-center justify-center rounded-md bg-primary"><Text className="text-[10px] font-bold text-primary-foreground" aria-hidden>{entry.by.name.slice(0, 1).toUpperCase()}</Text></View>}
      <Text className="flex-1 text-sm leading-5">{text}</Text>
      <Text className="text-xs leading-5 tabular-nums text-muted-foreground">{atTime(entry.at)}</Text>
    </View>
  )
}

function PeoplePanel({ s }: { s: Session }) {
  const { height } = useWindowDimensions()
  const history = useCardHistory(s.id, `${s.assignee} ${s.updatedAt} ${s.column} ${s.archivedAt} ${s.label}`)
  const created = useCardPeopleText({ createdBy: s.createdBy })
  return (
    <ScrollView style={{ maxHeight: height * 0.65 }}>
      <SheetTitle>{t('Zuständig')}</SheetTitle>
      <InCharge s={s} />
      <View className="my-2 h-px bg-border" />
      <SheetTitle>{t('Verlauf')}</SheetTitle>
      {history.length
        ? <View testID="card-history">{[...history].reverse().map((e, i) => <HistoryLine key={`${e.at}-${i}`} entry={e} />)}</View>
        : <Text className="px-2 py-1 text-sm text-muted-foreground">{created || t('Noch nichts festgehalten.')}</Text>}
    </ScrollView>
  )
}

export function CardPeopleHost() {
  const id = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => openId, () => null)
  const s = useStore((st) => (id ? sessionOf(st, id) : undefined))
  const wide = isWide()
  const open = !!s
  const close = () => setOpenId(null)
  const box = useRef<ComponentRef<typeof View>>(null)
  useLayer(open && wide)
  useKeyboardInside(box, open && wide)
  useKeydown((e) => { if (open && wide && e.key === 'Escape') { e.preventDefault(); close() } })
  if (!wide) return <BottomSheet open={open} onClose={close} testID="card-people">{s && <PeoplePanel key={s.id} s={s} />}</BottomSheet>
  if (!s) return null
  return (
    <View className="absolute inset-0 z-50 items-center justify-center">
      <Pressable {...({ dataSet: { hkAnim: 'overlay' } } as object)} className={OVERLAY} onPress={close} accessibilityRole="none" />
      <View ref={box} role="dialog" aria-label={t('Zuständig und Verlauf')} {...({ dataSet: { hkAnim: 'dialog' } } as object)} className={cn(DIALOG, 'w-[420px] max-w-full')} style={shadow('lg')} testID="card-people">
        <DialogHeader title={t('Zuständig und Verlauf')} subtitle={s.title || t('Ohne Titel')} onClose={close} />
        <View className="p-3"><PeoplePanel key={s.id} s={s} /></View>
      </View>
    </View>
  )
}
