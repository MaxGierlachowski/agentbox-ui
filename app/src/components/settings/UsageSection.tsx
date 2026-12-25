// Settings → Usage: what the assistant used in the last days (server/src/usage.mjs): the total, what kind of
// work it went to, and the chats and routines that used the most.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { UsageGroup, UsageSum, UsageView } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Segmented } from '@/components/ui/segmented'
import { loadUsage } from '@/lib/store'
import { t } from '@/lib/i18n'
import { cost, tokens } from '@/lib/usage'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { botName } from './SystemBotSection'

function kindLabel(g: Pick<UsageGroup, 'kind' | 'name'>, ace: string | null) {
  if (g.kind === 'chat') return t('Chats')
  if (g.kind === 'routine') return t('Automationen')
  return g.name === ace ? t('{name} im Hintergrund', { name: botName() }) : g.name || ''
}

/** The cost, or why there is none: a subscription covers it, or the model has no known price. */
function amount(sum: UsageSum) {
  if (sum.costUsd > 0) return cost(sum.costUsd)
  return sum.included > 0 ? t('im Abo enthalten') : t('Preis unbekannt')
}

const Amount = ({ sum }: { sum: UsageSum }) => (
  <View className="items-end">
    <Text className="text-dense font-medium tabular-nums">{amount(sum)}</Text>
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
      <View className={D ? 'self-start' : undefined}><Segmented value={days} onChange={setDays} options={[{ id: '7', label: t('7 Tage') }, { id: '30', label: t('30 Tage') }]} /></View>
      {!!error && <Text className="text-sm text-muted-foreground">{t('Verbrauch nicht geladen: {error}', { error })}</Text>}
      {!error && !view && <Text className="text-sm text-muted-foreground">{t('Lädt …')}</Text>}
      {!error && !!view && <Usage view={view} />}
    </>
  )
}

function Usage({ view }: { view: UsageView }) {
  if (!view.top.length) return <Text className="text-sm text-muted-foreground" testID="usage-empty">{t('In diesem Zeitraum wurde nichts verbraucht.')}</Text>
  return (
    <>
      <SettingsGroup testID="usage-total">
        <SettingRow label={t('Gesamt')} description={t('Geschätzt nach Listenpreisen. Coding Agents laufen über ihre eigenen Konten und sind nicht dabei.')}><Amount sum={view.total} /></SettingRow>
        {view.groups.map((g) => <SettingRow key={`${g.kind}:${g.name || ''}`} label={kindLabel(g, view.ace)}><Amount sum={g} /></SettingRow>)}
      </SettingsGroup>
      <SettingsGroup title={t('Am meisten verbraucht')} description={t('War ein Chat im Zeitraum aktiv, zählt alles seit seinem Start.')} testID="usage-top">
        {view.top.map((i) => <SettingRow key={`${i.name || ''}:${i.id}`} label={i.title || t('Ohne Titel')} description={kindLabel(i, view.ace)}><Amount sum={i} /></SettingRow>)}
      </SettingsGroup>
    </>
  )
}
