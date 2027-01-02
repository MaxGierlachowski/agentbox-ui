// The board's person filter: everybody's cards, mine, or somebody else's. Per device, only with several people on the box.
import { useRef, useState, type ComponentRef } from 'react'
import { ScrollView, View, useWindowDimensions } from 'react-native'
import { ChevronDown, UserRound, UsersRound } from 'lucide-react-native'
import { BottomSheet, SheetItem, SheetTitle } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { useMe, useSeveralPeople } from '@/lib/me'
import { openMenu } from '@/lib/menu'
import { isWide } from '@/lib/nav'
import { usePeople } from '@/lib/people'
import { setPrefs, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { PersonAvatar } from './PersonAvatar'

const ALL = 'all'

/** `flush`: the button's content starts where the button does (-ml-3 takes back its own padding, both in rem). */
export function PersonFilter({ flush = false }: { flush?: boolean } = {}) {
  const several = useSeveralPeople()
  const me = useMe()
  const people = usePeople()
  const chosen = useStore((s) => s.personFilter) ?? ALL
  const [sheet, setSheet] = useState(false)
  const { height } = useWindowDimensions()
  const ref = useRef<ComponentRef<typeof View>>(null)
  if (!several) return null
  const others = Object.values(people).filter((p) => p.id !== me?.id && (!p.gone || p.id === chosen))
  const options = [{ id: ALL, text: t('Alle') }, { id: 'me', text: t('Meine') }, ...others.map((p) => ({ id: p.id, text: p.name }))]
  const pick = (id: string) => { setSheet(false); haptic('select'); setPrefs({ personFilter: id === ALL ? null : id }) }
  const open = () => {
    if (!isWide()) { setSheet(true); return }
    const [all, mine, ...rest] = options.map((o) => ({ ...o, checked: o.id === chosen }))
    ref.current?.measureInWindow((x, y, _w, h) => openMenu([all, mine, ...(rest.length ? ['-' as const, ...rest] : [])], { x, y: y + h + 4 }, pick))
  }
  const person = chosen === 'me' ? me : people[chosen]
  const text = options.find((o) => o.id === chosen)?.text ?? t('Alle')
  const on = chosen !== ALL
  return (
    <View ref={ref} collapsable={false}>
      <Button variant={on ? 'secondary' : 'ghost'} size="sm" className={flush ? '-ml-3' : undefined} onPress={open} accessibilityLabel={t('Karten von: {who}', { who: text })} testID="person-filter">
        {person ? <PersonAvatar person={person} size={18} label="" /> : <Icon as={UsersRound} size={D ? 14 : 18} tone="muted-foreground" />}
        <Text className={cn('text-xs', !on && 'text-muted-foreground')} numberOfLines={1}>{text}</Text>
        <Icon as={ChevronDown} size={12} tone="muted-foreground" />
      </Button>
      <BottomSheet open={sheet} onClose={() => setSheet(false)} testID="person-filter-sheet">
        <SheetTitle>{t('Karten von')}</SheetTitle>
        <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
          {options.map((o) => <SheetItem key={o.id} icon={o.id === ALL ? UsersRound : UserRound} label={o.text} selected={o.id === chosen} onPress={() => pick(o.id)} testID={`person-filter-${o.id}`} />)}
        </ScrollView>
      </BottomSheet>
    </View>
  )
}
