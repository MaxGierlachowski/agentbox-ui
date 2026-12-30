// The owner's own mail server, so that the box can send invitations itself. Without one the link goes out by hand.
import { useState } from 'react'
import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { boxPost, errorText, tryBox } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import type { Me } from '@/lib/me'
import { toast } from '@/lib/store'
import type { MailServer, MailState } from '@/lib/team'
import { SettingRow, SettingsGroup } from '../parts'

type Port = '465' | '587'

function MailForm({ saved, onSaved }: { saved: MailState | null; onSaved: (mail: MailState | null) => void }) {
  const [host, setHost] = useState(saved?.host ?? '')
  const [port, setPort] = useState<Port>(saved?.port === 465 ? '465' : '587')
  const [user, setUser] = useState(saved?.user ?? '')
  const [from, setFrom] = useState(saved?.from ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The box gives a saved password only to the server and user it was entered for.
  const kept = !!saved?.passwordSet && saved.host === host.trim() && saved.user === user.trim()
  const ready = !!host.trim() && from.includes('@') && (kept || !saved?.passwordSet || !!password) && !busy
  const save = async () => {
    if (!ready) return
    setBusy(true); setError('')
    const server: MailServer & { password?: string } = { host: host.trim(), port: Number(port) as 465 | 587, user: user.trim(), from: from.trim(), ...(password ? { password } : {}) }
    try { onSaved(await boxPost<MailState | null>('members/saveMail', { server })) } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  const plain = { autoCapitalize: 'none', autoCorrect: false, autoComplete: 'off' } as const
  return (
    <View className="gap-3 p-4" testID="mail-form">
      <Input {...plain} value={from} onChangeText={setFrom} inputMode="email" placeholder={t('Absender, z. B. box@example.com')} accessibilityLabel={t('Absender')} testID="mail-from" />
      <Input {...plain} value={host} onChangeText={setHost} placeholder={t('Server, z. B. smtp.example.com')} accessibilityLabel={t('Server')} testID="mail-host" />
      <View className="self-start"><Segmented fit value={port} options={[{ id: '587', label: t('Port 587') }, { id: '465', label: t('Port 465') }]} onChange={setPort} /></View>
      <Input {...plain} value={user} onChangeText={setUser} placeholder={t('Benutzername beim Mailserver')} accessibilityLabel={t('Benutzername beim Mailserver')} testID="mail-user" />
      <Input {...plain} value={password} onChangeText={setPassword} onSubmitEditing={save} secureTextEntry autoComplete="new-password" placeholder={kept ? t('Passwort ist gespeichert. Zum Ändern neu eingeben') : saved?.passwordSet ? t('Passwort für den geänderten Zugang') : t('Passwort')} accessibilityLabel={t('Passwort beim Mailserver')} testID="mail-password" />
      {!!error && <Text className="text-xs text-destructive" accessibilityRole="alert">{error}</Text>}
      <Button size="sm" className="self-start" onPress={save} disabled={!ready} testID="mail-save"><Text>{t('Speichern')}</Text></Button>
    </View>
  )
}

export function MailGroup({ saved, onSaved, me }: { saved: MailState | null; onSaved: (mail: MailState | null) => void; me: Me }) {
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState(me.email ?? '')
  const [busy, setBusy] = useState(false)
  const test = async () => {
    setBusy(true)
    if (await tryBox(boxPost('members/testMail', { to: to.trim() }))) toast(t('Testmail an {mail} ist unterwegs', { mail: to.trim() }), 'success')
    setBusy(false)
  }
  const remove = async () => {
    if (!await confirm(t('Mailserver entfernen?'), t('Einladungen verschickst du danach wieder selbst.'), t('Entfernen'))) return
    const done = await tryBox(boxPost<MailState | null>('members/saveMail', { server: null }).then(() => true))
    if (done) { onSaved(null); setOpen(false) }
  }
  return (
    <SettingsGroup title={t('Einladungen per Mail')} testID="mail">
      <SettingRow label={t('Eigener Mailserver')} description={saved ? t('Die Box schickt Mails als {from}.', { from: saved.from }) : t('Freiwillig. Damit verschickt die Box Einladungen selbst.')}>
        {saved && <Button size="sm" variant="ghost" onPress={remove} testID="mail-remove"><Text className="text-destructive">{t('Entfernen')}</Text></Button>}
        <Button size="sm" variant="outline" onPress={() => setOpen(!open)} testID="mail-open"><Text>{open ? t('Schließen') : saved ? t('Ändern') : t('Einrichten')}</Text></Button>
      </SettingRow>
      {open && <MailForm saved={saved} onSaved={(m) => { onSaved(m); setOpen(false) }} />}
      {saved && !open && (
        <SettingRow label={t('Testmail')} description={t('Prüft, ob der Mailserver deine Box senden lässt')} stack>
          <View className="flex-row items-center gap-2">
            <Input className="min-w-0 flex-1 web:w-52" value={to} onChangeText={setTo} inputMode="email" autoCapitalize="none" placeholder="name@example.com" accessibilityLabel={t('Empfänger der Testmail')} testID="mail-test-to" />
            <Button size="sm" variant="outline" onPress={test} disabled={busy || !to.includes('@')} testID="mail-test"><Text>{t('Senden')}</Text></Button>
          </View>
        </SettingRow>
      )}
    </SettingsGroup>
  )
}
