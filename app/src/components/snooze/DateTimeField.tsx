// "Pick date & time" on a phone: the platform's own picker (iOS inline calendar with time; Android its date
// and time dialogs). The web and the desktop app use DateTimeField.web.tsx.
import { Platform, View } from 'react-native'
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { clock, t } from '@/lib/i18n'

export function DateTimeField({ value, onChange, min }: { value: Date; onChange: (d: Date) => void; min: Date }) {
  if (Platform.OS === 'ios') {
    return <DateTimePicker value={value} mode="datetime" display="inline" minimumDate={min} minuteInterval={5} onChange={(_, d) => d && onChange(d)} testID="snooze-datetime" />
  }
  const open = (mode: 'date' | 'time') => DateTimePickerAndroid.open({ value, mode, is24Hour: true, minimumDate: mode === 'date' ? min : undefined, onChange: (e, d) => { if (e.type === 'set' && d) onChange(d) } })
  return (
    <View className="gap-2" testID="snooze-datetime">
      <Text className="text-center text-touch tabular-nums">{clock(value.getTime() / 1000)}</Text>
      <View className="flex-row gap-2">
        <Button variant="outline" className="flex-1" onPress={() => open('date')}><Text>{t('Datum')}</Text></Button>
        <Button variant="outline" className="flex-1" onPress={() => open('time')}><Text>{t('Uhrzeit')}</Text></Button>
      </View>
    </View>
  )
}
