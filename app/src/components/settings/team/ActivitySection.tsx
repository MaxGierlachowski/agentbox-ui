// Settings → Team → Activity: who changed what on the box, newest first. Never contents or values.
import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { Bot, Server, UserRound } from 'lucide-react-native'
import { PersonAvatar } from '@/components/people/PersonAvatar'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyBox } from '@/components/ui/empty'
import { Icon } from '@/components/ui/icon'
import { SectionLabel } from '@/components/ui/section-label'
import { boxGet, errorText, useBox } from '@/lib/box-api'
import { dayLabel, deviceLocale, t } from '@/lib/i18n'
import type { Activity, ActivityEntry, DirectoryEntry } from '@/lib/team'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { OptionPicker } from '../OptionPicker'
import { useBotName } from '../SystemBotSection'
import { Waiting } from '../work/SetupWidget'
import { didText } from './texts'

const TIME = new Intl.DateTimeFormat(deviceLocale, { hour: '2-digit', minute: '2-digit' })
const EVERYBODY = 'all'

function Entry({ entry, person, first }: { entry: ActivityEntry; person?: DirectoryEntry; first: boolean }) {
  const bot = useBotName()
  const { by } = entry
  const name = by.kind === 'ace' ? bot : person?.name ?? by.name
  return (
    <View className={cn('flex-row items-center gap-3 px-4', D ? 'min-h-11 py-2' : 'min-h-14 py-2.5', !first && 'border-t border-border')} testID="activity-entry">
      {person ? <PersonAvatar person={person} size={24} /> : (
        <View className="h-6 w-6 items-center justify-center rounded-full bg-muted"><Icon as={by.kind === 'ace' ? Bot : by.kind === 'system' ? Server : UserRound} size={13} tone="muted-foreground" /></View>
      )}
      <Text className={cn('min-w-0 flex-1', D ? 'text-dense' : 'text-sm')}>
        <Text className={cn('font-medium', D ? 'text-dense' : 'text-sm')}>{name}</Text>
        {person?.gone && <Text className="text-xs text-muted-foreground">{` (${t('nicht mehr dabei')})`}</Text>}
        {` ${didText(entry, bot)}`}
      </Text>
      <Text className="text-xs tabular-nums text-muted-foreground">{TIME.format(new Date(entry.at))}</Text>
    </View>
  )
}

export function ActivitySection() {
  const directory = useBox<DirectoryEntry[]>('members/directory')
  const [who, setWho] = useState(EVERYBODY)
  const [entries, setEntries] = useState<ActivityEntry[]>()
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const asked = useRef('')
  const load = useCallback(async (before?: string) => {
    const question = `${who}/${before}`
    asked.current = question
    setError(undefined)
    try {
      const page = await boxGet<Activity>('members/activity', { limit: 50, ...(who === EVERYBODY ? {} : { person: who }), ...(before ? { before } : {}) })
      if (asked.current !== question) return
      setEntries((list) => (before ? [...list ?? [], ...page.entries] : page.entries))
      setNext(page.next)
    } catch (e) { if (asked.current === question) setError(errorText(e)) }
  }, [who])
  useEffect(() => { load() }, [load])

  const people = directory.data ?? []
  const days = Object.entries(Object.groupBy(entries ?? [], (e) => dayLabel(Date.parse(e.at) / 1000))) as [string, ActivityEntry[]][]
  return (
    <>
      <View className="flex-row items-center gap-3">
        <Text className="flex-1 px-1 text-sm text-muted-foreground">{t('Änderungen an Team und Box der letzten 180 Tage. Karten haben ihren eigenen Verlauf.')}</Text>
        <OptionPicker label={t('Person')} icon={UserRound} value={who} options={[{ id: EVERYBODY, name: t('Alle') }, ...people.map((p) => ({ id: p.id, name: p.name, ...(p.gone ? { hint: t('nicht mehr dabei') } : {}) }))]} onChange={setWho} testID="activity-person" />
      </View>
      {!entries ? <Waiting error={error} reload={load} /> : !entries.length ? <EmptyBox testID="activity-empty">{t('Hier ist noch nichts passiert.')}</EmptyBox> : days.map(([day, list]) => (
        <View key={day} className="gap-2">
          <View className="px-1"><SectionLabel>{day}</SectionLabel></View>
          <Card className="overflow-hidden">{list.map((e, i) => <Entry key={e.id} entry={e} first={i === 0} person={e.by.kind === 'person' ? people.find((p) => p.id === e.by.id) : undefined} />)}</Card>
        </View>
      ))}
      {entries && error && <Text className="text-sm text-destructive">{error}</Text>}
      {next && <Button variant="outline" className="self-center" onPress={() => load(next)} testID="activity-more"><Text>{t('Ältere zeigen')}</Text></Button>}
    </>
  )
}
