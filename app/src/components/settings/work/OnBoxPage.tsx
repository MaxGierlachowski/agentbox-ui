// Until a part has its own page in the app: the way to the box's page for it (lib/box-setup.ts).
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { openSetupPage, servedByBox, type SetupId } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'

export function OnBoxPage({ part }: { part: SetupId }) {
  const served = servedByBox()
  return (
    <SettingsGroup>
      <SettingRow label={t('Auf deiner Agentbox')} description={served ? t('Ansehen, verbinden und ändern') : t('Öffne deine Agentbox im Browser, um das einzurichten.')}>
        {served && <Button size="sm" variant="outline" onPress={() => openSetupPage(part)}><Text>{t('Öffnen')}</Text></Button>}
      </SettingRow>
    </SettingsGroup>
  )
}
