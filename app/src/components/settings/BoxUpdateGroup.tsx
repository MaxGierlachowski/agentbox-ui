// Settings → About on a box installed by agentbox: its version and, when a newer agentbox release is out, a button
// that updates the box (lib/box-update.ts). The update restarts every service, this backend too, so the connection
// drops for a while; BackendVersionHint keeps asking until the run is over.
// A box from before this feature answers 404: then the command to run on the box.
import { useEffect } from 'react'
import { UPDATE_COMMAND } from '@shared/backend-version'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { loadBoxUpdate, setAutoUpdate, startBoxUpdate, useBoxUpdate } from '@/lib/box-update'
import { useCan } from '@/lib/me'
import { copyText } from '@/lib/clipboard'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { stageText } from '../BackendVersionHint'
import { InfoRow, SettingRow, SettingsGroup } from './parts'

export function BoxUpdateGroup() {
  const allowed = useCan('box.manage')
  const onBox = useStore((s) => s.backend?.install === 'agentbox') && allowed
  const { box: state, error } = useBoxUpdate()
  useEffect(() => { if (onBox) loadBoxUpdate() }, [onBox])
  if (!onBox || !state) return null

  if (state === 'old') {
    const command = UPDATE_COMMAND.agentbox!
    return (
      <SettingsGroup title="Box">
        <SettingRow stack label={t('Box updaten')} description={t('Diese Box kann sich noch nicht selbst updaten. Einmal auf der Box ausführen, danach geht es hier:')}>
          <Text selectable className="font-mono text-xs leading-4" testID="box-update-command">{command}</Text>
          <Button size="sm" variant="outline" className="mt-2 self-start" onPress={() => copyText(command)}><Text>{t('Befehl kopieren')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
    )
  }

  const status = state.running ? stageText(state)
    : state.failed ? t('Das letzte Update hat nicht geklappt. Versuch es noch einmal.')
    : state.available ? t('Version {v} ist verfügbar.', { v: state.latest! })
    : state.latest ? t('Aktuell') : t('Konnte nicht prüfen, ob es ein Update gibt.')

  return (
    <SettingsGroup title="Box">
      <InfoRow label={t('Version')} value={state.current} />
      <SettingRow label={t('Box updaten')} description={error || status} testID="box-update">
        {state.available && !state.running && (
          <Button size="sm" testID="box-update-start" onPress={startBoxUpdate}><Text>{t('Jetzt updaten')}</Text></Button>
        )}
      </SettingRow>
      {/* A box from before rc.13 sends no `auto`. */}
      {state.auto !== undefined && (
        <SettingRow label={t('Automatisch updaten')} description={t('Neue Versionen installieren sich nachts zwischen 3 und 5 Uhr, wenn gerade nichts arbeitet.')}>
          <Switch value={state.auto} onValueChange={setAutoUpdate} testID="box-update-auto" />
        </SettingRow>
      )}
    </SettingsGroup>
  )
}
