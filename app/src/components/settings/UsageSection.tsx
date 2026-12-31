// Settings → Usage: how much of each subscription's usage windows is spent (SubscriptionLimits), then what the
// assistant used in the last days (server/src/usage.mjs): the total, what kind of work it went to, and the chats and
// routines that used the most.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { SpendMonth, UsageGroup, UsageSum, UsageView } from '@shared/types'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { Segmented } from '@/components/ui/segmented'
import { loadUsage, saveSpendLimit } from '@/lib/store'
import { lang, t } from '@/lib/i18n'
import { cost, tokens } from '@/lib/usage'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { Placeholder } from './Settled'
import { SubscriptionLimits } from './SubscriptionLimits'
import { botName } from './SystemBotSection'

function kindLabel(g: Pick<UsageGroup, 'kind' | 'name'>, ace: string | null) {
  if (g.kind === 'chat') return t('Chats')
  if (g.kind === 'routine') return t('Automationen')
  return g.name === ace ? t('{name} im Hintergrund', { name: botName() }) : g.name || ''
}

/** The cost, or why there is none: a subscription covers it, or the model has no known price. */
function amount(sum: UsageSum) {
  if (sum.costUsd > 0) return cost(sum.costUsd)
  return sum.included > 0 ? t('Im Abo enthalten') : t('Preis unbekannt')
}

/** What the part a subscription covers would have cost. */
function worth({ costUsd, worthUsd }: UsageSum) {
  if (!worthUsd) return ''
  return costUsd > 0 ? t('dazu im Abo, wäre etwa {amount}', { amount: cost(worthUsd) }) : t('wäre etwa {amount}', { amount: cost(worthUsd) })
}

/** Where the figures come from. */
function origin(prices: UsageView['prices']) {
  if (!prices) return t('Geschätzt nach Listenpreisen. Coding Agents laufen über ihre eigenen Konten und sind nicht dabei.')
  const date = new Date(prices.at).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })
  return t('Nach den Listenpreisen von {source}, Stand {date}. Coding Agents laufen über ihre eigenen Konten und sind nicht dabei.', { source: prices.source, date })
}

const Amount = ({ sum }: { sum: UsageSum }) => (
  <View className="items-end">
    <Text className="text-dense font-medium tabular-nums">{amount(sum)}</Text>
    {!!worth(sum) && <Text className="text-xs tabular-nums text-muted-foreground">{worth(sum)}</Text>}
    <Text className="text-xs tabular-nums text-muted-foreground">{t('{n} Token', { n: tokens(sum.tokens) })}</Text>
  </View>
)

export function UsageSection() {
  const [days, setDays] = useState<'7' | '30'>('30')
  const [view, setView] = useState<UsageView | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    loadUsage(Number(days))
      .then((v) => { if (active) { setView(v); setError('') } })
      .catch((e) => { if (active) setError(String(e?.message || e)) })
    return () => { active = false }
  }, [days])
  return (
    <>
      <SubscriptionLimits />
      <View className={D ? 'self-start' : undefined}><Segmented value={days} onChange={setDays} options={[{ id: '7', label: t('7 Tage') }, { id: '30', label: t('30 Tage') }]} /></View>
      {!!error && <Text className="text-sm text-muted-foreground">{t('Verbrauch nicht geladen: {error}', { error })}</Text>}
      {!error && !view && <Placeholder heights={[240, 200]} />}
      {!error && !!view?.month && (view.total.costUsd > 0 || view.month.limit !== null) && <Month initial={view.month} />}
      {!error && !!view && <Usage view={view} />}
    </>
  )
}

/** What this month cost so far, and the amount at which the owner wants a notice. */
function Month({ initial }: { initial: SpendMonth }) {
  const [month, setMonth] = useState(initial)
  const [text, setText] = useState(initial.limit === null ? '' : String(initial.limit))
  const [error, setError] = useState('')
  const since = new Date(month.since)
  async function save() {
    const limit = text.trim() ? Number(text.trim().replace(',', '.')) : null
    if (limit === month.limit) return setError('')
    if (limit !== null && !(limit > 0)) return setError(t('Bitte einen Betrag über 0 eingeben.'))
    try {
      setMonth((await saveSpendLimit(limit)).month)
      setError('')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <SettingsGroup testID="usage-month">
      <SettingRow label={t('Dieser Monat')} description={since.getDate() > 1 ? t('Gezählt seit {date}.', { date: since.toLocaleDateString(lang, { day: 'numeric', month: 'long' }) }) : undefined}>
        <Text className="text-dense font-medium tabular-nums">{cost(month.usd)}</Text>
      </SettingRow>
      <SettingRow label={t('Bescheid geben ab')} description={error || t('Betrag in Dollar im Monat. Nur ein Hinweis, nichts wird angehalten.')}>
        <Text className="text-dense text-muted-foreground">$</Text>
        <Input value={text} onChangeText={setText} onBlur={save} placeholder={t('Kein Betrag')} inputMode="decimal" maxLength={8} className="min-h-9 w-28 text-right" accessibilityLabel={t('Bescheid geben ab')} testID="usage-limit" />
      </SettingRow>
    </SettingsGroup>
  )
}

function Usage({ view }: { view: UsageView }) {
  if (!view.top.length) return <Text className="text-sm text-muted-foreground" testID="usage-empty">{t('In diesem Zeitraum wurde nichts verbraucht.')}</Text>
  return (
    <>
      <SettingsGroup testID="usage-total">
        <SettingRow label={t('Gesamt')} description={origin(view.prices)} stack><Amount sum={view.total} /></SettingRow>
        {view.groups.map((g) => <SettingRow key={`${g.kind}:${g.name || ''}`} label={kindLabel(g, view.ace)}><Amount sum={g} /></SettingRow>)}
      </SettingsGroup>
      <SettingsGroup title={t('Am meisten verbraucht')} description={t('War ein Chat im Zeitraum aktiv, zählt alles seit seinem Start.')} testID="usage-top">
        {view.top.map((i) => <SettingRow key={`${i.name || ''}:${i.id}`} label={i.title || t('Ohne Titel')} description={kindLabel(i, view.ace)}><Amount sum={i} /></SettingRow>)}
      </SettingsGroup>
    </>
  )
}
