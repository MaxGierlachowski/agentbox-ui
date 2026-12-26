// A new name for a paired device.
import { useState } from 'react'
import { Platform, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DEVICE_NAME_MAX, deviceError } from '@/lib/devices'
import { t } from '@/lib/i18n'
import { DeviceDialog } from './DeviceDialog'

export function RenameDialog({ device, onClose, onSave }: { device: { id: string; name: string } | null; onClose: () => void; onSave: (id: string, name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [forId, setForId] = useState<string | null>(null)
  if (device && device.id !== forId) { setForId(device.id); setName(device.name); setError(null) }
  const clean = name.replace(/\s+/g, ' ').trim()
  const save = async () => {
    if (!device || !clean) return
    setBusy(true)
    try { await onSave(device.id, clean) } catch (e) { setError(deviceError(e)) } finally { setBusy(false) }
  }
  return (
    <DeviceDialog
      open={!!device}
      onClose={onClose}
      title={t('Gerät umbenennen')}
      subtitle={t('So erscheint es auf allen deinen Geräten.')}
      testID="device-rename-dialog"
      footer={(
        <>
          <Button variant="outline" onPress={onClose}><Text>{t('Abbrechen')}</Text></Button>
          <Button disabled={!clean || busy || clean === device?.name} onPress={save} testID="device-rename-save"><Text>{t('Speichern')}</Text></Button>
        </>
      )}
    >
      <View className="gap-1.5">
        <Input value={name} onChangeText={(v) => { setName(v); setError(null) }} maxLength={DEVICE_NAME_MAX} autoFocus={Platform.OS === 'web'} onSubmitEditing={save} returnKeyType="done" accessibilityLabel={t('Name')} testID="device-rename-input" />
        <Text className="text-xs tabular-nums text-muted-foreground">{`${[...name].length}/${DEVICE_NAME_MAX}`}</Text>
        {!!error && <Text className="text-sm text-destructive" testID="device-rename-error">{error}</Text>}
      </View>
    </DeviceDialog>
  )
}
