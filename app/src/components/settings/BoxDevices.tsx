// Settings → Devices on a box: the box itself keeps the paired devices (agentbox: devices/* of the box API).
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Copy, Pencil, QrCode as QrIcon, Trash2 } from 'lucide-react-native'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { RenameDialog } from '@/components/devices/RenameDialog'
import { StepPhone } from '@/components/setup/StepPhone'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { EmptyBox } from '@/components/ui/empty'
import { boxPost, tryBox, useBox, type BoxDevice, type Pairing } from '@/lib/box-api'
import { copyText } from '@/lib/clipboard'
import { confirm } from '@/lib/confirm'
import { deviceDate } from '@/lib/devices'
import { relTime, t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { Waiting } from './work/SetupWidget'

const time = (iso: string) => new Date(iso).getTime()

/** The same code for a computer: as a link for the Agentbox apps, as a command for the terminal. */
function OnComputer({ pairing }: { pairing: Pairing }) {
  return (
    <View className="gap-3 border-t border-border pt-4">
      <Text className="text-sm font-medium">{t('Auf einem Computer')}</Text>
      <View className="gap-2">
        <Text className="text-sm text-muted-foreground">{t('Kopiere den Link und füge ihn dort in der Agentbox App ein.')}</Text>
        <Button variant="outline" size="sm" className="self-start" onPress={() => copyText(pairing.pwaLink)} testID="pair-copy-link"><Icon as={Copy} size={16} /><Text>{t('Link kopieren')}</Text></Button>
      </View>
      <View className="gap-2">
        <Text className="text-sm text-muted-foreground">{t('Oder ohne App, wenn agentbox dort installiert ist: Führe diesen Befehl aus und öffne {url}.', { url: 'http://localhost:8080' })}</Text>
        <Text className="rounded-md bg-muted px-3 py-2 font-mono text-xs" selectable testID="pair-command">{pairing.connectCommand}</Text>
        <Button variant="outline" size="sm" className="self-start" onPress={() => copyText(pairing.connectCommand)} testID="pair-copy-command"><Icon as={Copy} size={16} /><Text>{t('Befehl kopieren')}</Text></Button>
      </View>
    </View>
  )
}

/** `old` is shown on a box from before these routes. */
export function BoxDevices({ old }: { old: ReactNode }) {
  const list = useBox<BoxDevice[]>('devices/list')
  const [pairing, setPairing] = useState(false)
  const [renaming, setRenaming] = useState<BoxDevice | null>(null)
  if (list.old) return old
  if (!list.data) return <Waiting error={list.error} reload={list.reload} />

  const seen = (d: BoxDevice) => time(d.lastSeenAt ?? d.createdAt)
  const devices = [...list.data].sort((a, b) => seen(b) - seen(a))
  const closePairing = () => { setPairing(false); list.reload() }
  const remove = async (d: BoxDevice) => {
    if (!await confirm(t('„{name}“ entfernen?', { name: d.name }), t('„{name}“ verliert sofort den Zugriff. Später koppeln geht wieder, mit einem neuen Code.', { name: d.name }), t('Entfernen'))) return
    await tryBox(boxPost('devices/revoke', { id: d.id }))
    list.reload()
  }
  return (
    <>
      <SettingsGroup title={t('Koppeln')} testID="devices-pair-group">
        <SettingRow label={t('Neues Gerät koppeln')} description={t('Dein Handy oder ein anderer Computer. Der Code gilt einmal und 10 Minuten.')}>
          <Button size="sm" onPress={() => setPairing(true)} testID="devices-pair"><Icon as={QrIcon} size={16} tone="primary-foreground" /><Text>{t('Koppeln')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup title={t('Gekoppelte Geräte')} description={t('Sie erreichen deine Agentbox von überall, verschlüsselt und ohne VPN.')} testID="settings-devices">
        {devices.length ? devices.map((d) => (
          <SettingRow
            key={d.id}
            label={d.name}
            description={`${d.lastSeenAt ? t('zuletzt {when}', { when: relTime(time(d.lastSeenAt) / 1000) || t('gerade') }) : t('noch nie benutzt')} · ${t('gekoppelt am {date}', { date: deviceDate(time(d.createdAt)) })}`}
            testID={`device-${d.id}`}
          >
            <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={() => setRenaming(d)} accessibilityLabel={t('„{name}“ umbenennen', { name: d.name })} testID={`device-rename-${d.id}`}><Icon as={Pencil} size={16} tone="muted-foreground" /></Button>
            <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={() => remove(d)} accessibilityLabel={t('„{name}“ entfernen', { name: d.name })} testID={`device-remove-${d.id}`}><Icon as={Trash2} size={16} tone="destructive" /></Button>
          </SettingRow>
        )) : <EmptyBox className="m-3" testID="devices-empty">{t('Noch keine gekoppelten Geräte.')}</EmptyBox>}
      </SettingsGroup>
      <DeviceDialog open={pairing} onClose={closePairing} title={t('Neues Gerät koppeln')} testID="box-pairing">
        {pairing && <StepPhone onDone={closePairing} action={t('Fertig')} more={(p) => <OnComputer pairing={p} />} />}
      </DeviceDialog>
      <RenameDialog device={renaming} onClose={() => setRenaming(null)} onSave={async (id, name) => { await boxPost('devices/rename', { id, name }); setRenaming(null); list.reload() }} />
    </>
  )
}
