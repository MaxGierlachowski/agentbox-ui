// Skills & MCPs: what the coding agents bring along from the owner's claude.ai account. The switch for all of them is in
// Settings → AI account, each connection itself is managed in claude.ai. Here the owner may let the agents use single
// ones without asking (boxes that know it send `trusted`); every other one, also one added later, keeps asking.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { StatusDot } from '@/components/status'
import { boxGet, type AiStatus } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { trustPrivateConnection, usePrivateConnections, type PrivateConnection } from '@/lib/private-connections'

const STATE: Record<PrivateConnection['state'], { tone: 'success' | 'warning' | 'danger'; text: string }> = {
  connected: { tone: 'success', text: 'Verbunden' },
  'needs-login': { tone: 'warning', text: 'Anmeldung in claude.ai nötig' },
  failed: { tone: 'danger', text: 'Antwortet nicht' },
}

/** The names of the accounts, asked only when there is more than one. */
function useAccountNames(wanted: boolean) {
  const [names, setNames] = useState<Record<string, string>>({})
  useEffect(() => {
    if (wanted) boxGet<AiStatus>('ai/status').then((ai) => setNames(Object.fromEntries(ai.accounts.map((a) => [a.slug, a.label])))).catch(() => {})
  }, [wanted])
  return names
}

export function PrivateConnections({ query }: { query: string }) {
  const { data, waiting } = usePrivateConnections()
  const me = useMe()
  const [busy, setBusy] = useState<string | null>(null)
  // Only the owner decides (without a team the one person is the owner); an older box can not.
  const trusted = data?.trusted && (!me || me.role === 'owner') ? data.trusted : null
  const trust = async (name: string, on: boolean) => {
    setBusy(name)
    await trustPrivateConnection(name, on)
    setBusy(null)
  }
  const accounts = data?.enabled ? data.accounts : []
  const names = useAccountNames(accounts.length > 1)
  const wanted = query.trim().toLowerCase()
  const rows = accounts.flatMap((a) => (a.connections ?? []).map((c) => ({ ...c, slug: a.slug }))).filter((c) => c.name.toLowerCase().includes(wanted))
  if (!rows.length && (!waiting || wanted)) return null
  const origin = (slug: string) => (accounts.length > 1 ? t('aus deinem claude.ai Konto „{name}“', { name: names[slug] ?? slug }) : t('aus deinem claude.ai Konto'))
  return (
    <View className="gap-2" testID="private-connections">
      <View className="gap-0.5 px-1">
        <SectionLabel>{t('Private Verbindungen der Coding Agents')}</SectionLabel>
        <Text className="text-xs text-muted-foreground">{t('Ausschalten kannst du sie in den Einstellungen unter KI Konto.')}</Text>
        {trusted && <Text className="text-xs text-muted-foreground" testID="private-trust-note">{t('Vor jeder Benutzung fragen dich die Agents. Mit „Ohne Rückfrage“ tun sie es bei dieser Verbindung nicht mehr, auch wenn sie dort etwas ändern oder löschen.')}</Text>}
      </View>
      <Card className="overflow-hidden">
        {rows.map((c, i) => (
          <View key={`${c.slug}:${c.name}`} className={i ? 'border-t border-border' : ''} testID="private-connection">
            <View className="flex-row items-center gap-3 px-4 py-2.5">
              <StatusDot tone={STATE[c.state].tone} />
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-medium" numberOfLines={1}>{c.name}</Text>
                <Text className="text-xs text-muted-foreground">{origin(c.slug)}</Text>
              </View>
              <Text className="text-xs text-muted-foreground">{t(STATE[c.state].text)}</Text>
            </View>
            {trusted && (
              <View className="flex-row items-center gap-3 px-4 pb-2.5 pl-9">
                <Text className="min-w-0 flex-1 text-xs text-muted-foreground">{t('Ohne Rückfrage')}</Text>
                <Switch value={trusted.includes(c.name)} disabled={busy !== null} onValueChange={(on) => trust(c.name, on)} accessibilityLabel={t('{name} ohne Rückfrage benutzen', { name: c.name })} testID="private-trust-switch" />
              </View>
            )}
          </View>
        ))}
        {waiting && (
          <View className="flex-row items-center gap-3 px-4 py-2.5" role="status" testID="private-waiting">
            <Spinner />
            <View className="min-w-0 flex-1">
              <Text className="text-sm">{t('Wird bei Claude nachgesehen …')}</Text>
              <Text className="text-xs text-muted-foreground">{t('Das kann bis zu einer Minute dauern.')}</Text>
            </View>
          </View>
        )}
      </Card>
    </View>
  )
}
