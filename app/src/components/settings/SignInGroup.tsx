// Settings → About on a box: the owner's password. On a box of Agentbox Cloud one signs in through the account there.
import { useState } from 'react'
import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { boxPost, errorText, useBox } from '@/lib/box-api'
import { useCloudLinks } from '@/lib/box-cloud'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from './parts'

const MIN = 12

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = !!current && next.length >= MIN && !busy
  const save = async () => {
    if (!ready) return
    setBusy(true); setError('')
    try { await boxPost('auth/changePassword', { current, next }); onDone() } catch (e) { setError(errorText(e)) }
    setBusy(false)
  }
  return (
    <View className="gap-3 p-4" testID="password-form">
      <Input value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" placeholder={t('Aktuelles Passwort')} accessibilityLabel={t('Aktuelles Passwort')} testID="password-current" />
      <Input value={next} onChangeText={setNext} onSubmitEditing={save} secureTextEntry autoComplete="new-password" placeholder={t('Neues Passwort')} accessibilityLabel={t('Neues Passwort')} testID="password-next" />
      <Text className="text-xs text-muted-foreground">{t('Mindestens {n} Zeichen, am besten mehrere Wörter. Danach meldest du dich überall neu an.', { n: MIN })}</Text>
      {!!error && <Text className="text-xs text-destructive" accessibilityRole="alert" testID="password-error">{error}</Text>}
      <Button size="sm" className="self-start" onPress={save} disabled={!ready} testID="password-save">{busy && <Spinner />}<Text>{t('Passwort ändern')}</Text></Button>
    </View>
  )
}

export function SignInGroup() {
  const { data } = useBox<{ hasPassword?: boolean }>('auth/me')
  const cloud = useCloudLinks()
  const [open, setOpen] = useState(false)
  const [changed, setChanged] = useState(false)
  if (data?.hasPassword === false && cloud) return <SettingsGroup title={t('Anmeldung')} testID="sign-in"><SettingRow label={t('Du meldest dich mit deinem Agentbox Konto an.')} /></SettingsGroup>
  if (!data?.hasPassword) return null
  return (
    <SettingsGroup title={t('Anmeldung')} testID="sign-in">
      <SettingRow label={t('Passwort')} description={changed ? t('Dein Passwort ist geändert.') : t('Damit meldest du dich im Browser an deiner Agentbox an.')}>
        <Button size="sm" variant="outline" onPress={() => setOpen(!open)} testID="password-open"><Text>{open ? t('Abbrechen') : t('Ändern')}</Text></Button>
      </SettingRow>
      {open && <PasswordForm onDone={() => { setOpen(false); setChanged(true) }} />}
    </SettingsGroup>
  )
}
