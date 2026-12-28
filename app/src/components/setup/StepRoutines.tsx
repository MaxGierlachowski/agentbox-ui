// What Ace does without being asked: the routines that fit the owner's work, each with its own days and time. Nothing starts
// before the owner says so. Starting them takes the box some seconds each, in the chat nobody waits for that.
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { CalendarDays, Clock } from 'lucide-react-native'
import { OptionPicker } from '@/components/settings/OptionPicker'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { useAiCheck } from '@/lib/ai-check'
import { boxPost, errorText, useBox, type Workflow } from '@/lib/box-api'
import { dismissSetup, loadSetup, useSetup } from '@/lib/box-setup'
import { lang, t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { runStep } from '@/lib/step-run'
import { daysOf, WEEK, weekday } from '@/lib/schedule'
import { cn } from '@/lib/utils'
import { Foot, Loading, Problem, RISE, Title, type StepProps } from './kit'

const REPEATS: [Workflow['repeat'], () => string][] = [
  ['daily', () => t('Jeden Tag')], ['weekdays', () => t('Werktags')], ['weekly', () => t('Bestimmte Tage')], ['monthly', () => t('Am 1. im Monat')],
]
const two = (n: number) => String(n).padStart(2, '0')
const steps = (count: number, by: number) => Array.from({ length: count / by }, (_, i) => two(i * by))

type Plan = Pick<Workflow, 'repeat' | 'time'> & { days: number[] }
const planOf = (w: Workflow): Plan => ({ repeat: w.repeat, time: w.time, days: daysOf(w) })
const same = (a: Plan, b: Plan) => a.repeat === b.repeat && a.time === b.time && (a.repeat !== 'weekly' || a.days.join() === b.days.join())

/** `several`: older boxes know only one weekday per routine. */
function When({ name, plan, several, onChange, testID }: { name: string; plan: Plan; several: boolean; onChange: (plan: Plan) => void; testID: string }) {
  const [hour, minute] = plan.time.split(':')
  const minutes = [...new Set([...steps(60, 5), minute])].sort()
  const options = (list: string[]) => list.map((x) => ({ id: x, name: x }))
  const toggleDay = (day: number) => {
    haptic('select')
    const days = !several ? [day] : plan.days.includes(day) ? plan.days.filter((d) => d !== day) : [...plan.days, day]
    onChange({ ...plan, days: WEEK.filter((d) => days.includes(d)) })
  }
  return (
    <View className={cn('gap-2.5', RISE)}>
      <View className="flex-row flex-wrap items-center gap-2">
        <OptionPicker label={t('Wann läuft {name}?', { name })} options={REPEATS.map(([id, label]) => ({ id, name: label() }))} value={plan.repeat} onChange={(repeat) => onChange({ ...plan, repeat: repeat as Plan['repeat'] })} icon={CalendarDays} testID={`${testID}-repeat`} />
        <View className="flex-row items-center gap-1">
          <Text className="pr-1 text-sm text-muted-foreground">{t('um')}</Text>
          <OptionPicker label={t('Stunde für {name}', { name })} options={options(steps(24, 1))} value={hour} onChange={(h) => onChange({ ...plan, time: `${h}:${minute}` })} icon={Clock} testID={`${testID}-hour`} />
          <Text className="text-sm text-muted-foreground">:</Text>
          <OptionPicker label={t('Minute für {name}', { name })} options={options(minutes)} value={minute} onChange={(m) => onChange({ ...plan, time: `${hour}:${m}` })} icon={Clock} testID={`${testID}-minute`} />
        </View>
      </View>
      {plan.repeat === 'weekly' && (
        <View className="flex-row flex-wrap gap-1.5" role="group" accessibilityLabel={t('Tage für {name}', { name })}>
          {WEEK.map((day) => {
            const on = plan.days.includes(day)
            return (
              <Pressable key={day} accessibilityRole={several ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={weekday(day, lang)} onPress={() => toggleDay(day)} testID={`${testID}-day-${day}`}
                className={cn('h-10 w-10 items-center justify-center rounded-full border web:transition-colors', on ? 'border-primary bg-primary' : 'border-border bg-background web:hover:bg-muted')}>
                <Text className={cn('text-xs font-medium', on && 'text-primary-foreground')}>{weekday(day, lang, 'short')}</Text>
              </Pressable>
            )
          })}
        </View>
      )}
    </View>
  )
}

export function StepRoutines({ onDone, onLater, action, inChat }: StepProps) {
  const { data: list, error, reload } = useBox<Workflow[]>('workflows/list')
  const checking = useAiCheck().busy
  const noAi = useSetup()?.areas.some((a) => a.id === 'ai' && !a.done) && !checking
  const [on, setOn] = useState<Record<string, boolean>>({})
  const [plans, setPlans] = useState<Record<string, Plan>>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!list) return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Loading />

  // The first one is offered switched on; nothing runs before the button is pressed.
  const running = list.some((w) => w.active)
  const isOn = (w: Workflow, i: number) => on[w.name] ?? (running ? w.active : i === 0)
  const now = (w: Workflow) => plans[w.name] ?? planOf(w)
  const wanted = list.filter(isOn)
  const valid = wanted.every((w) => now(w).repeat !== 'weekly' || now(w).days.length)
  const start = (w: Workflow) => {
    const { repeat, time, days } = now(w)
    return boxPost('workflows/start', { name: w.name, prompt: w.prompt, repeat, time, ...(repeat === 'weekly' ? { day: days[0], ...(w.days ? { days } : {}) } : {}) })
  }
  const save = async () => {
    const left = [
      ...wanted.filter((w) => !w.active || !same(now(w), planOf(w))).map((w) => () => start(w)),
      ...list.filter((w) => w.active && !wanted.includes(w)).map((w) => () => boxPost('workflows/stop', { name: w.name })),
    ]
    const total = left.length
    const work = async (tell?: (done: number, total: number) => void) => {
      while (left.length) {
        tell?.(total - left.length, total)
        await left[0]()
        left.shift()
      }
      if (wanted.length) await loadSetup()
      else await dismissSetup('routines')
    }
    if (inChat) { runStep('routines', work); onDone(); return }
    setBusy(true)
    setProblem(null)
    try { await work(); onDone() } catch (e) { setProblem(errorText(e)); setBusy(false); reload() }
  }
  return (
    <View className="gap-2.5">
      {list.map((w, i) => {
        const active = isOn(w, i)
        return (
          <View key={w.name} className={cn('gap-2 rounded-xl border px-3 py-3', active ? 'border-primary/60 bg-primary/10' : 'border-border bg-background')} testID={`routine-${i}`}>
            <View className="flex-row items-center gap-3"><Title title={w.name} note={w.prompt} /><Switch value={active} onValueChange={(v) => setOn({ ...on, [w.name]: v })} accessibilityLabel={w.name} testID={`routine-switch-${i}`} /></View>
            {active && <When name={w.name} plan={now(w)} several={!!w.days} onChange={(plan) => setPlans({ ...plans, [w.name]: plan })} testID={`routine-${i}`} />}
            {active && !!w.missing?.length && <Text className="text-xs text-warning-foreground" testID={`routine-missing-${i}`}>{t('Anmeldung fehlt: {apps}. Verbinde sie unter Apps und Dienste, sonst findet Ace dort nichts.', { apps: w.missing.join(', ') })}</Text>}
          </View>
        )
      })}
      {!list.length && <Text className="text-sm text-muted-foreground">{t('Für deine Arbeit gibt es noch keine fertige Routine. Sag Ace jederzeit, was regelmäßig passieren soll.')}</Text>}
      {!!wanted.length && noAi && <Text className="text-sm text-muted-foreground">{t('Sie laufen, sobald eine KI verbunden ist.')}</Text>}
      {!!problem && <Problem text={problem} />}
      <Foot action={!list.length ? t('Weiter@@setup') : !wanted.length ? t('Im Moment keine') : action ?? (wanted.length === 1 ? t('Diese Routine starten') : t('Diese Routinen starten'))} busy={busy} disabled={!valid} onPress={save} onLater={onLater} hint={valid ? undefined : t('Wähle mindestens einen Tag.')} />
    </View>
  )
}
