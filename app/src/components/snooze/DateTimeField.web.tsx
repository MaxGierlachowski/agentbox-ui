// "Pick date & time" on the web and in the desktop app: a small month calendar and a time field built from
// the app's primitives. No <input type="datetime-local">: WKWebView (the macOS desktop app) shows none.
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { parseClock } from '@shared/snooze'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { monthLabel, t, weekdayHeads } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const two = (n: number) => String(n).padStart(2, '0')

/** `value` in the device's time zone; `min`: days before it cannot be picked. */
export function DateTimeField({ value, onChange, min }: { value: Date; onChange: (d: Date) => void; min: Date }) {
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1))
  const [clock, setClock] = useState(`${two(value.getHours())}:${two(value.getMinutes())}`)
  const valid = !!parseClock(clock)
  const first = (month.getDay() + 6) % 7 // Monday first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))]
  const today = new Date(min.getFullYear(), min.getMonth(), min.getDate())
  const pickDay = (d: Date) => onChange(new Date(d.getFullYear(), d.getMonth(), d.getDate(), value.getHours(), value.getMinutes()))
  const typeClock = (s: string) => {
    setClock(s)
    const hm = parseClock(s)
    if (hm) onChange(new Date(value.getFullYear(), value.getMonth(), value.getDate(), hm[0], hm[1]))
  }
  const cell = D ? 'h-8' : 'h-11'
  return (
    <View className="gap-3" testID="snooze-datetime">
      <View className="flex-row items-center">
        <Button variant="ghost" size="icon-sm" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} disabled={month <= new Date(today.getFullYear(), today.getMonth(), 1)} accessibilityLabel={t('Voriger Monat')}><Icon as={ChevronLeft} size={16} /></Button>
        <Text className="flex-1 text-center text-sm font-medium" testID="snooze-month">{monthLabel(month)}</Text>
        <Button variant="ghost" size="icon-sm" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} accessibilityLabel={t('Nächster Monat')} testID="snooze-next-month"><Icon as={ChevronRight} size={16} /></Button>
      </View>
      <View>
        <View className="flex-row">
          {weekdayHeads().map((w) => <Text key={w} className="flex-1 text-center text-meta text-muted-foreground">{w}</Text>)}
        </View>
        <View className="flex-row flex-wrap">
          {cells.map((d, i) => {
            if (!d) return <View key={`e${i}`} className={cn('w-[14.2857%]', cell)} />
            const past = d < today
            const on = sameDay(d, value)
            return (
              <View key={d.getDate()} className={cn('w-[14.2857%] items-center justify-center p-0.5', cell)}>
                <Pressable
                  disabled={past}
                  onPress={() => pickDay(d)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: past }}
                  accessibilityLabel={d.toDateString()}
                  testID={`snooze-day-${d.getDate()}`}
                  className={cn('h-full w-full items-center justify-center rounded-md web:transition-colors', on ? 'bg-primary' : 'web:hover:bg-muted', sameDay(d, today) && !on && 'border border-border', past && 'opacity-40')}
                >
                  <Text className={cn('text-sm tabular-nums', on ? 'font-medium text-primary-foreground' : past ? 'text-muted-foreground' : 'text-foreground')}>{d.getDate()}</Text>
                </Pressable>
              </View>
            )
          })}
        </View>
      </View>
      <View className="flex-row items-center gap-2">
        <Text className="text-sm text-muted-foreground">{t('Uhrzeit')}</Text>
        <Input value={clock} onChangeText={typeClock} placeholder="09:00" inputMode="numeric" maxLength={5} accessibilityLabel={t('Uhrzeit')} testID="snooze-time" className={cn('w-20 text-center tabular-nums', !valid && 'border-destructive')} />
      </View>
    </View>
  )
}
