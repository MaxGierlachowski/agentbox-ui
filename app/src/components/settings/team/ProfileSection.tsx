// Settings → Team → My profile, for everybody: how others see one, what one signs in with, and one's devices.
import { useState } from 'react'
import { View } from 'react-native'
import { PersonAvatar } from '@/components/people/PersonAvatar'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { boxPost, errorText, tryBox, useBox, type BoxDevice } from '@/lib/box-api'
import { servedByBox } from '@/lib/box-setup'
import { confirm } from '@/lib/confirm'
import { getBackend } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { useMe, type Me } from '@/lib/me'
import { showSettings } from '@/lib/nav'
import { loadMe, loadPeople } from '@/lib/people'
import { isWebDesktop as D } from '@/lib/web-input'
import { SaveInput, SettingRow, SettingsGroup } from '../parts'
import { ColorPicker } from '../ProjectsSection'
import { PasswordForm, SignOutRow } from '../SignInGroup'
import { roleOf } from './texts'

const saveMe = async (changes: Partial<Pick<Me, 'name' | 'color' | 'email' | 'username'>>) => {
  await boxPost('members/updateMe', changes)
  await Promise.all([loadMe(), loadPeople()])
}
const FIELD = D ? 'w-64' : undefined

export function ProfileSection() {
  const me = useMe()!
  const devices = useBox<BoxDevice[]>('devices/list')
  const [open, setOpen] = useState(false)
  const [changed, setChanged] = useState(false)
  const cloud = me.source === 'cloud'
  const others = (devices.data ?? []).filter((d) => d.irohId !== getBackend()?.endpointId)

  const signOutDevices = async () => {
    if (!await confirm(t('Alle anderen Geräte abmelden?'), t('Dort meldest du dich danach mit deinem neuen Passwort wieder an.'), t('Abmelden'))) return
    await tryBox(Promise.all(others.map((d) => boxPost('devices/revoke', { id: d.id }))))
    devices.reload(); setChanged(false)
  }
  return (
    <>
      <View className="flex-row items-center gap-3.5" testID="profile-head">
        <PersonAvatar person={me} size={48} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-lg font-semibold tracking-tight">{me.name}</Text>
          <Text className="text-sm text-muted-foreground">{t('{role} in {team}', { role: roleOf(me), team: me.team.name })}</Text>
        </View>
      </View>
      <SettingsGroup title={t('So sehen dich die anderen')} testID="profile-look">
        <SettingRow label={t('Name')} stack><SaveInput value={me.name} onSave={(name) => saveMe({ name })} errorOf={errorText} className={FIELD} testID="profile-name" /></SettingRow>
        <SettingRow label={t('Farbe')} stack><ColorPicker value={me.color} onChange={(color) => { tryBox(saveMe({ color })) }} testID="profile-color" /></SettingRow>
      </SettingsGroup>
      <SettingsGroup title={t('Anmeldung')} description={t('Damit meldest du dich auf einem neuen Gerät an.')} testID="profile-sign-in">
        <SettingRow label={t('Mail')} description={cloud ? t('Kommt aus deinem Agentbox Konto') : undefined} stack={!cloud}>
          {cloud ? <Text className="text-dense text-muted-foreground" selectable>{me.email}</Text>
            : <SaveInput optional value={me.email ?? ''} onSave={(email) => saveMe({ email: email || null })} errorOf={errorText} maxLength={200} inputMode="email" autoCapitalize="none" autoCorrect={false} autoComplete="email" placeholder="name@example.com" className={FIELD} testID="profile-email" />}
        </SettingRow>
        <SettingRow label={t('Benutzername')} description={t('Geht statt der Mail. Kleine Buchstaben und Zahlen.')} stack>
          <SaveInput optional value={me.username ?? ''} onSave={(name) => saveMe({ username: name.toLowerCase() || null })} errorOf={errorText} maxLength={32} autoCapitalize="none" autoCorrect={false} autoComplete="username" placeholder={t('Keiner')} className={FIELD} testID="profile-username" />
        </SettingRow>
        <SettingRow
          label={t('Passwort')}
          description={changed ? t('Dein Passwort ist gespeichert.') : me.hasPassword ? t('Ist gesetzt') : cloud ? t('Lege eines fest, damit du dich auch ohne dein Agentbox Konto anmelden kannst.') : t('Lege eines fest, damit du dich auch auf anderen Geräten anmelden kannst.')}
          testID="profile-password"
        >
          <Button size="sm" variant="outline" onPress={() => { setOpen(!open); setChanged(false) }} testID="password-open"><Text>{open ? t('Abbrechen') : me.hasPassword ? t('Ändern') : t('Festlegen')}</Text></Button>
        </SettingRow>
        {open && <PasswordForm first={!me.hasPassword} save={(input) => boxPost('members/setPassword', input)} onDone={() => { setOpen(false); setChanged(true); loadMe() }} />}
        {changed && others.length > 0 && (
          <SettingRow label={t('Auch alle anderen Geräte abmelden?')} description={t('Sonst bleiben sie angemeldet.')} testID="password-devices">
            <Button size="sm" variant="outline" onPress={signOutDevices} testID="password-sign-out-devices"><Text>{t('Abmelden')}</Text></Button>
          </SettingRow>
        )}
        {servedByBox() && <SignOutRow />}
      </SettingsGroup>
      <SettingsGroup title={t('Meine Geräte')}>
        <SettingRow label={devices.data ? (devices.data.length === 1 ? t('1 Gerät') : t('{n} Geräte', { n: devices.data.length })) : t('Geräte')} description={t('Umbenennen, entfernen oder ein neues koppeln')}>
          <Button size="sm" variant="outline" onPress={() => showSettings('devices')} testID="profile-devices"><Text>{t('Ansehen')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
    </>
  )
}
