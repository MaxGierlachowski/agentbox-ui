// Settings → Usage, "Abo-Limits": how much of each subscription the box is signed in to is spent (server/src/subscriptions.mjs):
// per subscription its plan and who uses it (the chats and Ace, the coding agents), and per usage window a bar with the
// percent used and when it resets. Near the limit the bar and the figure turn to the warning colours. A reading that could
// not be renewed stays with its age; a login that cannot be read says why. Hidden when nothing is connected and on a
// backend without the route.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { Subscription, SubscriptionReason, SubscriptionUser, SubscriptionWindow, SubscriptionsView } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Badge } from '@/components/ui/badge'
import { TONE_TEXT, type Tone } from '@/components/ui/tone'
import { ApiError } from '@/lib/connection'
import { loadSubscriptionLimits } from '@/lib/store'
import { LOCALE, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { Placeholder } from './Settled'
import { botName } from './SystemBotSection'

const REFRESH_MS = 120_000
const PENDING_MS = 5_000
const PENDING_TRIES = 3

/** The tone of a window: warning from 80 %, danger from 95 %. */
export function limitTone(usedPct: number): Tone {
  if (usedPct >= 95) return 'danger'
  return usedPct >= 80 ? 'warning' : 'default'
}
const BAR: Record<string, string> = { default: 'bg-primary', warning: 'bg-warning', danger: 'bg-destructive' }

const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime() }

/** "Wird heute um 19:00 zurückgesetzt", "… morgen …", "… am Freitag …", further out with the date; in the device's locale. */
export function resetText(at: number | null, now = Date.now()) {
  if (!at) return ''
  if (at <= now) return t('Wird gerade zurückgesetzt')
  const time = new Date(at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((startOfDay(at) - startOfDay(now)) / 86_400_000)
  if (days === 0) return t('Wird heute um {time} zurückgesetzt', { time })
  if (days === 1) return t('Wird morgen um {time} zurückgesetzt', { time })
  const day = new Date(at).toLocaleDateString(LOCALE, days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' })
  return t('Wird am {day} um {time} zurückgesetzt', { day, time })
}

export function windowName(w: SubscriptionWindow) {
  if (w.kind === 'session') return t('5-Stunden-Limit')
  if (w.kind === 'weekly') return t('Wochenlimit')
  if (w.kind === 'model') return t('Wochenlimit {model}', { model: w.model || w.label })
  return w.label
}

/** Who uses a subscription, as people know them: the chats and Ace, the coding agents (and through what). */
export function userName(u: Pick<SubscriptionUser, 'id' | 'label'>) {
  return u.id === 'hermes' ? t('Chats & {name}', { name: botName() }) : t('Coding Agents ({name})', { name: u.label || u.id })
}

function reasonText(reason: SubscriptionReason | null) {
  if (reason === 'login') return t('Die Anmeldung gilt nicht mehr. Der Account muss neu verbunden werden.')
  if (reason === 'busy') return t('Der Anbieter gibt den Stand gerade nicht heraus. Später klappt es wieder.')
  if (reason === 'timeout') return t('Die Abfrage hat zu lange gedauert.')
  return t('Der Stand lässt sich gerade nicht abrufen.')
}

/** How old a reading is: "5 min", "2 h", else the date and time. */
function age(at: number, now = Date.now()) {
  const min = Math.max(1, Math.round((now - at) / 60_000))
  if (min < 60) return t('vor {n} min', { n: min })
  if (min < 24 * 60) return t('vor {n} h', { n: Math.round(min / 60) })
  return new Date(at).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })
}

function LimitBar({ w }: { w: SubscriptionWindow }) {
  const pct = Math.round(w.usedPct)
  const tone = limitTone(w.usedPct)
  const name = windowName(w)
  const reset = resetText(w.resetsAt)
  return (
    <View className="gap-1.5" testID="usage-limit-window">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className={cn('min-w-0 flex-1', D ? 'text-dense' : 'text-sm')} numberOfLines={1}>{name}</Text>
        <Text className={cn('tabular-nums', D ? 'text-dense' : 'text-sm', tone === 'default' ? 'text-muted-foreground' : cn('font-medium', TONE_TEXT[tone]))}>{t('{pct} % genutzt', { pct })}</Text>
      </View>
      <View className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} accessibilityLabel={name}>
        <View className={cn('h-full rounded-full', BAR[tone])} style={{ width: `${Math.min(100, Math.max(pct, pct > 0 ? 1 : 0))}%` }} />
      </View>
      {!!reset && <Text className="text-xs text-muted-foreground">{reset}</Text>}
    </View>
  )
}

function SubscriptionBlock({ s }: { s: Subscription }) {
  const users = s.usedBy.map(userName).join(', ')
  const account = s.account && s.account !== s.name ? s.account : null
  return (
    <View className={cn('gap-3 px-4', D ? 'py-3' : 'py-3.5')} testID={`usage-limit-${s.key}`}>
      <View className="gap-0.5">
        <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
          <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{account || s.name}</Text>
          {!!s.plan && <Badge variant="muted"><Text>{s.plan}</Text></Badge>}
        </View>
        <Text className="text-xs text-muted-foreground">{t('Genutzt von {who}', { who: users })}</Text>
      </View>
      {s.windows.map((w) => <LimitBar key={`${w.kind}:${w.model || w.label}`} w={w} />)}
      {!s.windows.length && <Text className={cn('text-xs', TONE_TEXT.warning)}>{reasonText(s.reason)}</Text>}
      {!!s.windows.length && s.stale && !!s.at && (
        <Text className="text-xs text-muted-foreground" testID="usage-limit-stale">{s.reason ? t('Stand {age}. {reason}', { age: age(s.at), reason: reasonText(s.reason) }) : t('Stand {age}', { age: age(s.at) })}</Text>
      )}
    </View>
  )
}

export function SubscriptionLimits() {
  const [view, setView] = useState<SubscriptionsView | null>(null)
  const [error, setError] = useState('')
  const [gone, setGone] = useState(false)
  useEffect(() => {
    let active = true
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () => {
      loadSubscriptionLimits()
        .then((v) => {
          if (!active) return
          // Anything but the expected shape (a stand-in backend's `{}`) counts as nothing connected.
          setView({ items: Array.isArray(v?.items) ? v.items : [], problems: Array.isArray(v?.problems) ? v.problems : [], pending: !!v?.pending })
          setError('')
          // A source still reading (Hermes' first look after a restart): ask again soon, a few times.
          const pending = !!v?.pending && tries++ < PENDING_TRIES
          timer = setTimeout(load, pending ? PENDING_MS : REFRESH_MS)
        })
        .catch((e) => {
          if (!active) return
          if (e instanceof ApiError && e.status === 404) return setGone(true)
          setError(String(e?.message || e))
        })
    }
    load()
    return () => { active = false; clearTimeout(timer) }
  }, [])
  if (gone) return null
  if (error && !view) return <Text className="text-sm text-muted-foreground" testID="usage-limits-error">{t('Abo-Limits nicht geladen: {error}', { error })}</Text>
  if (!view) return <Placeholder heights={[150]} />
  if (!view.items.length && !view.problems.length) return null
  return (
    <SettingsGroup title={t('Abo-Limits')} description={t('Wie viel der Nutzungsfenster deiner Abos verbraucht ist.')} testID="usage-limits">
      {view.items.map((s) => <SubscriptionBlock key={s.key} s={s} />)}
      {view.problems.map((p) => (
        <SettingRow key={p.source} label={userName({ id: p.source, label: p.label })} description={reasonText(p.reason)} />
      ))}
    </SettingsGroup>
  )
}
