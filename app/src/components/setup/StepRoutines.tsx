// What Ace does without being asked: the routines that fit the owner's work, each with its own time. Nothing starts
// before the owner says so.
import { useState } from 'react'
import { View } from 'react-native'
import { parseClock } from '@shared/snooze'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, useBox, type Workflow } from '@/lib/box-api'
import { dismissSetup, loadSetup, useSetup } from '@/lib/box-setup'
import { lang, t } from '@/lib/i18n'
import { weekday } from '@/lib/schedule'
import { cn } from '@/lib/utils'
import { Foot, Loading, Problem, RISE, Title, type StepProps } from './kit'

const REPEATS: Record<Workflow['repeat'], (day: number) => string> = {
  daily: () => t('Täglich um'), weekdays: () => t('Werktags um'), weekly: (day) => t('Jeden {day} um', { day: weekday(day, lang) }), monthly: () => t('Jeden Monat um'),
}
const two = (n: number) => String(n).padStart(2, '0')

export function StepRoutines({ onDone, onLater, action }: StepProps) {
  const { data: list, error, reload } = useBox<Workflow[]>('workflows/list')
  const noAi = useSetup()?.areas.some((a) => a.id === 'ai' && !a.done)
  const [on, setOn] = useState<Record<string, boolean>>({})
  const [times, setTimes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!list) return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Loading />

  // The first one is offered switched on; nothing runs before the button is pressed.
  const running = list.some((w) => w.active)
  const isOn = (w: Workflow, i: number) => on[w.name] ?? (running ? w.active : i === 0)
  const timeOf = (w: Workflow) => times[w.name] ?? w.time
  const wanted = list.filter(isOn)
  const valid = wanted.every((w) => parseClock(timeOf(w)))
  const save = async () => {
    setBusy(true)
    setProblem(null)
    try {
      for (const w of wanted) {
        const [h, m] = parseClock(timeOf(w))!
        const time = `${two(h)}:${two(m)}`
        if (!w.active || w.time !== time) await boxPost('workflows/start', { name: w.name, prompt: w.prompt, repeat: w.repeat, time, ...(w.day === undefined ? {} : { day: w.day }) })
      }
      for (const w of list) if (w.active && !wanted.includes(w)) await boxPost('workflows/stop', { name: w.name })
      if (wanted.length) await loadSetup()
      else await dismissSetup('routines')
      onDone()
    } catch (e) { setProblem(errorText(e)); setBusy(false); reload() }
  }
  return (
    <View className="gap-2.5">
      {list.map((w, i) => {
        const active = isOn(w, i)
        return (
          <View key={w.name} className={cn('gap-2 rounded-xl border px-3 py-3', active ? 'border-primary/60 bg-primary/10' : 'border-border bg-background')} testID={`routine-${i}`}>
            <View className="flex-row items-center gap-3"><Title title={w.name} note={w.prompt} /><Switch value={active} onValueChange={(v) => setOn({ ...on, [w.name]: v })} accessibilityLabel={w.name} testID={`routine-switch-${i}`} /></View>
            {active && (
              <View className={cn('flex-row items-center gap-2', RISE)}>
                <Text className="text-sm text-muted-foreground">{REPEATS[w.repeat](w.day ?? 1)}</Text>
                <Input value={timeOf(w)} onChangeText={(v) => setTimes({ ...times, [w.name]: v })} inputMode="numeric" maxLength={5} placeholder="08:00" accessibilityLabel={t('Uhrzeit für {name}', { name: w.name })} testID={`routine-time-${i}`} className={cn('w-20 text-center tabular-nums', !parseClock(timeOf(w)) && 'border-destructive')} />
              </View>
            )}
            {active && !!w.missing?.length && <Text className="text-xs text-warning-foreground" testID={`routine-missing-${i}`}>{t('Anmeldung fehlt: {apps}. Verbinde sie unter Apps und Dienste, sonst findet Ace dort nichts.', { apps: w.missing.join(', ') })}</Text>}
          </View>
        )
      })}
      {!list.length && <Text className="text-sm text-muted-foreground">{t('Für deine Arbeit gibt es noch keine fertige Routine. Sag Ace jederzeit, was regelmäßig passieren soll.')}</Text>}
      {!!wanted.length && noAi && <Text className="text-sm text-muted-foreground">{t('Sie laufen, sobald eine KI verbunden ist.')}</Text>}
      {!!problem && <Problem text={problem} />}
      <Foot action={!list.length ? t('Weiter@@setup') : !wanted.length ? t('Im Moment keine') : action ?? (wanted.length === 1 ? t('Diese Routine starten') : t('Diese Routinen starten'))} busy={busy} disabled={!valid} onPress={save} onLater={onLater} hint={valid ? undefined : t('Schreib die Uhrzeit wie 08:00.')} />
    </View>
  )
}
