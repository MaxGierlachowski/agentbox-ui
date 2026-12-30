// Devices paired before the box had people belong to its owner. This asks once whose the device is: "Ja" keeps it so,
// "Nein" signs in as somebody else over the connection there is. Closed without an answer it comes back on the next
// start; until then everything keeps working.
import { useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, View, TextInput } from 'react-native'
import { useSegments } from 'expo-router'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { api, ApiError } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { loadMe, loadPeople } from '@/lib/people'
import { asReason, SignInError } from '@/lib/signin'
import { toast, useStore } from '@/lib/store'
import { thisDevice } from '@/lib/this-device'
import { LoginField, PasswordField, Problem } from './parts'
import { signInProblem } from './reasons'

const NOT_OVER = ['signin', 'join', 'pair', 'scan', 'onboarding', 'setup']

export function DeviceQuestion() {
  const me = useMe()
  const ready = useStore((s) => s.auth === 'ok' && !s.demo)
  const account = useStore((s) => s.account)
  const screen = useSegments()[0] ?? ''
  const [closed, setClosed] = useState<string | null>(null)
  if (!ready || me?.device?.confirmed !== false || closed === account || NOT_OVER.includes(screen)) return null
  return <Question key={account} name={me.name} onClose={() => setClosed(account)} />
}

function Question({ name, onClose }: { name: string; onClose: () => void }) {
  const [other, setOther] = useState(false)
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null)

  const answer = async (send: () => Promise<unknown>) => {
    setBusy(true); setError('')
    try {
      await send()
      await loadMe()
      onClose()
    } catch (e) { setError(signInProblem(e instanceof ApiError ? new SignInError(asReason(e.code)) : e, null)) }
    setBusy(false)
  }
  const yes = () => answer(() => api('/api/box/devices/confirm', { method: 'POST', json: { json: {} } }))
  const signIn = () => answer(async () => {
    const { person } = await api<{ person: { name: string } }>('/api/signin', { method: 'POST', json: { login: login.trim(), password, device: await thisDevice() } })
    void loadPeople()
    toast(t('Angemeldet als {name}', person), 'success')
  })

  if (!other) {
    return (
      <DeviceDialog
        open onClose={onClose} title={t('Bist du {name}?', { name })} testID="device-question"
        footer={<>
          <Button variant="outline" disabled={busy} onPress={() => { setError(''); setOther(true) }} testID="device-question-no"><Text>{t('Nein, jemand anderes')}</Text></Button>
          <Button disabled={busy} onPress={yes} testID="device-question-yes">{busy ? <ActivityIndicator color="#fff" /> : <Text>{t('Ja, das bin ich')}</Text>}</Button>
        </>}
      >
        <Text className="text-touch leading-6 text-muted-foreground">{t('Auf deiner Agentbox arbeiten jetzt mehrere Personen mit eigenem Namen. Dieses Gerät ist als {name} angemeldet. Was du hier tust, steht dort unter diesem Namen.', { name })}</Text>
        {!!error && <Problem>{error}</Problem>}
      </DeviceDialog>
    )
  }
  return (
    <DeviceDialog
      open onClose={onClose} title={t('Mit deinem Konto anmelden')} subtitle={t('Du hast noch keines? Bitte {name} um eine Einladung.', { name })} testID="device-question"
      footer={<>
        <Button variant="outline" disabled={busy} onPress={() => { setError(''); setOther(false) }}><Text>{t('Zurück')}</Text></Button>
        <Button disabled={busy || !login.trim() || !password} onPress={signIn} testID="signin-submit">{busy ? <ActivityIndicator color="#fff" /> : <Text>{t('Anmelden')}</Text>}</Button>
      </>}
    >
      <View className="gap-4" accessibilityRole={'form' as 'none'}>
        <LoginField value={login} onChangeText={setLogin} editable={!busy} onSubmitEditing={() => passwordField.current?.focus()} />
        <PasswordField ref={passwordField} value={password} onChangeText={setPassword} editable={!busy} onSubmitEditing={() => login.trim() && password && signIn()} />
        {!!error && <Problem>{error}</Problem>}
      </View>
    </DeviceDialog>
  )
}
