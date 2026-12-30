// The password form and signing out. Settings → About has both on a box without a team, with one they are in My profile. On a box of Agentbox Cloud one signs in through the account there.
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { boxPost, errorText, useBox } from '@/lib/box-api'
import { useCloudLinks } from '@/lib/box-cloud'
import { servedByBox } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { signOut, toast } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'

const MIN = 12

export type NewPassword = { current?: string; next: string; signOutDevices?: boolean }
/** `first`: there is no password yet. `devices`: also asks whether the other devices are signed out. */
export function PasswordForm({ first, devices, save: send, onDone }: { first?: boolean; devices?: boolean; save: (input: NewPassword) => Promise<unknown>; onDone: () => void }) {
  const [signOutDevices, setSignOutDevices] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = (first || !!current) && next.length >= MIN && !busy
  const save = async () => {
    if (!ready) return
    setBusy(true); setError('')
    try { await send({ ...(first ? {} : { current }), next, ...(signOutDevices ? { signOutDevices } : {}) }); onDone(); return } catch (e) { setError(errorText(e)) }
    setBusy(false)
  }
  return (
    <View className="gap-3 p-4" testID="password-form">
      {!first && <Input value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" placeholder={t('Aktuelles Passwort')} accessibilityLabel={t('Aktuelles Passwort')} testID="password-current" />}
      <Input value={next} onChangeText={setNext} onSubmitEditing={save} secureTextEntry autoComplete="new-password" placeholder={t('Neues Passwort')} accessibilityLabel={t('Neues Passwort')} testID="password-next" />
      <Text className="text-xs text-muted-foreground">{first || devices ? t('Mindestens {n} Zeichen, am besten mehrere Wörter.', { n: MIN }) : t('Mindestens {n} Zeichen, am besten mehrere Wörter. Danach meldest du dich überall neu an.', { n: MIN })}</Text>
      {devices && (
        <Pressable accessibilityRole="none" onPress={() => setSignOutDevices(!signOutDevices)} className={cn('flex-row items-center gap-3', !D && 'min-h-10')}>
          <Checkbox checked={signOutDevices} onCheckedChange={setSignOutDevices} accessibilityLabel={t('Alle anderen Geräte abmelden')} testID="password-devices" />
          <Text className="flex-1 text-dense">{t('Alle anderen Geräte abmelden')}</Text>
        </Pressable>
      )}
      {!!error && <Text className="text-xs text-destructive" accessibilityRole="alert" testID="password-error">{error}</Text>}
      <Button size="sm" className="self-start" onPress={save} disabled={!ready} testID="password-save">{busy && <Spinner />}<Text>{first ? t('Passwort festlegen') : t('Passwort ändern')}</Text></Button>
    </View>
  )
}

async function onSignOut() {
  if (!await signOut()) toast(t('Abmelden hat nicht geklappt. Versuch es noch einmal.'), 'error')
}

export function SignOutRow() {
  return (
    <SettingRow label={t('Dieser Browser')} description={t('Deine gekoppelten Geräte bleiben verbunden.')}>
      <Button size="sm" variant="outline" onPress={onSignOut} testID="sign-out"><Text>{t('Abmelden')}</Text></Button>
    </SettingRow>
  )
}

export function SignInGroup() {
  const team = !!useMe()
  const { data } = useBox<{ hasPassword?: boolean }>('auth/me')
  const cloud = useCloudLinks()
  const [open, setOpen] = useState(false)
  const [changed, setChanged] = useState(false)
  const served = servedByBox()
  const account = data?.hasPassword === false && !!cloud
  if (team || !data || (!account && !data.hasPassword && !served)) return null
  return (
    <SettingsGroup title={t('Anmeldung')} testID="sign-in">
      {account && <SettingRow label={t('Du meldest dich mit deinem Agentbox Konto an.')} />}
      {data.hasPassword && (
        <SettingRow label={t('Passwort')} description={changed ? t('Dein Passwort ist geändert.') : t('Damit meldest du dich im Browser an deiner Agentbox an.')}>
          <Button size="sm" variant="outline" onPress={() => setOpen(!open)} testID="password-open"><Text>{open ? t('Abbrechen') : t('Ändern')}</Text></Button>
        </SettingRow>
      )}
      {open && <PasswordForm save={(input) => boxPost('auth/changePassword', input)} onDone={() => { setOpen(false); setChanged(true) }} />}
      {served && <SignOutRow />}
    </SettingsGroup>
  )
}
