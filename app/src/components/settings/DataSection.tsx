// Settings → Your data on a box: everything as one file, out of this box and into it, and the box as a template.
import { useState } from 'react'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { errorText, useBox } from '@/lib/box-api'
import { servedByBox } from '@/lib/box-setup'
import { confirm } from '@/lib/confirm'
import { getBackend } from '@/lib/connection'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { pickFile } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { IN_APP } from './AccountLinks'

// The file can be many gigabytes: the browser itself loads and sends it, so only a page of the box can.
const fileUrl = (route: string) => `${getBackend()!.gateway.endpointId}/api/box/data/${route}`

function download() {
  const a = document.createElement('a')
  a.href = fileUrl('download')
  a.download = ''
  a.click()
}

async function restore(file: File): Promise<string[]> {
  const res = await fetch(fileUrl('restore'), { method: 'POST', body: file })
  const { error, failed = [] } = await res.json().catch(() => ({})) as { error?: string; failed?: string[] }
  if (!res.ok) throw new Error(error || t('Deine Daten konnten nicht zurückgespielt werden.'))
  return failed
}

function Restore() {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const start = async () => {
    const file = await pickFile('.gz,.tgz,application/gzip')
    if (!file || !(await confirm(t('{name} zurückspielen?', { name: file.name }), t('Die Chats auf dieser Box werden durch die aus der Datei ersetzt, ebenso Dateien, Fähigkeiten und Anweisungen mit gleichem Namen. Alles andere bleibt. Am Ende startet Ace neu.'), t('Zurückspielen')))) return
    setBusy(true); setResult('')
    try {
      const failed = await restore(file)
      setResult(failed.length ? t('Deine Daten sind zurück, nur diese Assistenten nicht: {names}', { names: failed.join(', ') }) : t('Deine Daten sind zurück.'))
    } catch (e) { setResult(errorText(e)) }
    setBusy(false)
  }
  return (
    <SettingRow label={t('Daten zurückspielen')} description={busy ? t('Läuft. Lass diese Seite so lange offen.') : result || t('Aus einer Datei, die du hier oder auf einer anderen Agentbox geladen hast')} testID="data-restore">
      <Button size="sm" variant="outline" onPress={start} disabled={busy} testID="data-restore-start">{busy && <Spinner />}<Text>{t('Datei wählen')}</Text></Button>
    </SettingRow>
  )
}

export function DataSection() {
  const template = useBox<string | null>('soul/templateUrl')
  return (
    <>
      <SettingsGroup title={t('Als Datei')} description={t('Deine Dateien, alle Chats und was deine Assistenten gelernt haben. Verbundene Konten und Schlüssel bleiben auf dieser Box.')} testID="data-file">
        {servedByBox() ? (
          <SettingRow label={t('Daten herunterladen')} description={t('Alles in einer Datei, zum Aufheben oder für den Umzug')}>
            <Button size="sm" variant="outline" onPress={download} testID="data-download"><Text>{t('Herunterladen')}</Text></Button>
          </SettingRow>
        ) : (
          <SettingRow label={t('Im Browser verfügbar')} description={t('Öffne deine Agentbox im Browser, um deine Daten zu laden oder zurückzuspielen.')} />
        )}
        {servedByBox() && <Restore />}
      </SettingsGroup>
      {!!template.data && !IN_APP && (
        <SettingsGroup title={t('Vorlage')} testID="data-template">
          <SettingRow label={t('Diese Box als Vorlage sichern')} description={t('Damit startet dein Team neue Boxen für dieselbe Arbeit. Dateien, Konten und Chats bleiben hier.')}>
            <Button size="sm" variant="outline" accessibilityRole="link" onPress={() => openExternal(template.data!)} testID="data-template-open"><Text>{t('Vorlage öffnen')}</Text></Button>
          </SettingRow>
        </SettingsGroup>
      )}
    </>
  )
}
