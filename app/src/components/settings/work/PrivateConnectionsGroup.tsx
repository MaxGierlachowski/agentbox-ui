// Settings → AI account: may the coding agents use the private connections of the owner's Claude account?
import { useState } from 'react'
import { Switch } from '@/components/ui/switch'
import { t } from '@/lib/i18n'
import { allowPrivateConnections, usePrivateConnections } from '@/lib/private-connections'
import { SettingRow, SettingsGroup } from '../parts'

export function PrivateConnectionsGroup() {
  const { data, error, old } = usePrivateConnections()
  const [busy, setBusy] = useState(false)
  // There from the start: arriving late it would push the rows below away from under a finger.
  if (!data && (old || error)) return null
  const change = async (enabled: boolean) => {
    setBusy(true)
    await allowPrivateConnections(enabled)
    setBusy(false)
  }
  return (
    <SettingsGroup title={t('Private Verbindungen')} description={t('Was du in deinem claude.ai Konto verbunden hast, zum Beispiel Gmail oder Notion, können auch deine Coding Agents benutzen. Sie fragen dich vorher.')} testID="ai-private-connections">
      <SettingRow label={t('Für Coding Agents erlauben')} description={t('Gilt für Agents, die danach starten.')}>
        <Switch value={!!data?.enabled} disabled={busy || !data} onValueChange={change} accessibilityLabel={t('Für Coding Agents erlauben')} testID="private-connections-switch" />
      </SettingRow>
    </SettingsGroup>
  )
}
