// Settings → Subscription & server: a hosted box keeps no billing data, so this leads to the dashboard that does.
import { Platform } from 'react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { useCloudLinks } from '@/lib/box-cloud'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from './parts'

function LinkRow({ label, description, url, testID }: { label: string; description: string; url: string; testID: string }) {
  return (
    <SettingRow label={label} description={description}>
      <Button variant="outline" size="sm" onPress={() => openExternal(url)} accessibilityRole="link" accessibilityLabel={label} testID={testID}><Text>{t('Öffnen')}</Text></Button>
    </SettingRow>
  )
}

export function CloudSection() {
  const links = useCloudLinks()
  if (!links) return null
  return (
    <SettingsGroup title="Agentbox Cloud" description={t('Diese Box läuft bei Agentbox Cloud. Server, Abo und Rechnungen verwaltest du dort im Dashboard, nicht hier.')}>
      <LinkRow label={t('Dashboard')} description={t('Deine Boxen: Laufzeit, Neustart, Backups und Zugriff')} url={links.dashboard} testID="cloud-dashboard" />
      <LinkRow label={t('Zahlung und Rechnungen')} description={t('Karte, nächste Abbuchung, bisher bezahlt und alle Rechnungen')} url={links.billing} testID="cloud-billing" />
      {/* The app stores do not allow a phone app to lead to a purchase outside of it. */}
      {Platform.OS === 'web' && <LinkRow label={t('Weitere Box')} description={t('Eine eigene Box für ein anderes Projekt oder einen Kunden')} url={links.newBox} testID="cloud-new-box" />}
    </SettingsGroup>
  )
}
