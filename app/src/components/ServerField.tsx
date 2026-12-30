// Where the sign-in page signs in: one line with the server, and on "Ändern" a field for another one. Nothing is
// taken over before it answered as an Agentbox, and its host always shows: that is who gets the password.
import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Server as ServerIcon } from 'lucide-react-native'
import { Field, Problem } from '@/components/signin/parts'
import { signInProblem } from '@/components/signin/reasons'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { lookUp, PRESET, serverHost, SignInError, type Server } from '@/lib/signin'

/** `ask`: an address somebody came with (#server=…), looked up at once. */
export function ServerField({ server, ask, disabled, onChange }: { server: Server | null; ask?: string; disabled: boolean; onChange: (s: Server) => void }) {
  const [open, setOpen] = useState(!server || !!ask)
  const [address, setAddress] = useState(ask ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const take = (s: Server) => { onChange(s); setOpen(false); setAddress(''); setError('') }
  const check = async (text: string) => {
    const host = serverHost(text)
    if (!host) { setError(t('Das ist keine Adresse. Sie sieht zum Beispiel so aus: box.example.org')); return }
    setBusy(true); setError('')
    try { take(await lookUp(host)) } catch (e) {
      setError(e instanceof SignInError && e.reason === 'unreachable' ? t('Unter {host} antwortet nichts. Prüfe die Adresse und deine Verbindung.', { host }) : signInProblem(e, null))
    }
    setBusy(false)
  }
  useEffect(() => { if (ask) check(ask) }, [ask])

  if (!open && server) {
    return (
      <View className="flex-row items-center gap-3 rounded-lg border border-border px-3 py-2" testID="signin-server">
        <Icon as={ServerIcon} size={16} tone="muted-foreground" />
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-medium" numberOfLines={1}>{server.name}</Text>
          {server.name !== server.host && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{server.host}</Text>}
        </View>
        <Button variant="ghost" size="sm" onPress={() => setOpen(true)} disabled={disabled} accessibilityLabel={t('Server ändern')} testID="signin-server-change"><Text>{t('Ändern')}</Text></Button>
      </View>
    )
  }
  return (
    <View className="gap-3 rounded-lg border border-border p-3" testID="signin-server">
      <Field label={t('Adresse deiner Agentbox')} value={address} onChangeText={setAddress} onSubmitEditing={() => check(address)} placeholder="box.example.org" editable={!busy} autoCapitalize="none" autoCorrect={false} spellCheck={false} inputMode="url" autoComplete="off" returnKeyType="go" note={t('Die Adresse nennt dir, wer die Box betreibt.')} testID="signin-server-address" />
      {!!error && <Problem>{error}</Problem>}
      <View className="flex-row flex-wrap gap-2">
        <Button variant="secondary" onPress={() => check(address)} disabled={busy || !address.trim()} testID="signin-server-check">{busy ? <ActivityIndicator /> : <Text>{t('Prüfen')}</Text>}</Button>
        {PRESET ? <Button variant="ghost" onPress={() => take(PRESET!)} disabled={busy} testID="signin-server-preset"><Text>{t('Zurück zur {name}', { name: PRESET.name })}</Text></Button>
          : server && <Button variant="ghost" onPress={() => { setOpen(false); setError('') }} disabled={busy}><Text>{t('Abbrechen')}</Text></Button>}
      </View>
    </View>
  )
}
