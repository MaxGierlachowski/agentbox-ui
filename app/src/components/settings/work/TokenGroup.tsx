// Settings → Code: an access token instead of the sign in, for a GitLab or GitHub server of one's own.
import { useState } from 'react'
import { View } from 'react-native'
import { Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxGet, boxPost, errorText, type Cli } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'

const HOME = { gh: 'github.com', glab: 'gitlab.com' }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The box needs the service's tool before it can sign in there. */
async function installed(id: Cli['id']) {
  const ready = async () => (await boxGet<Cli[]>('clis/status')).find((c) => c.id === id)?.installed
  if (await ready()) return
  await boxPost('toolkit/apply', { add: [`cli.${id}`] })
  for (let i = 0; i < 60 && !(await ready()); i++) await sleep(1500)
}

export function TokenGroup({ clis, onChange }: { clis: Cli[]; onChange: () => void }) {
  const [open, setOpen] = useState(false)
  const [cli, setCli] = useState<Cli['id']>('glab')
  const [typedHost, setHost] = useState<string>()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const host = typedHost ?? HOME[cli]
  const ready = token.trim().length >= 8 && /^[\w.-]+\.[a-z]{2,}(:\d+)?$/i.test(host.trim()) && !busy
  const save = async () => {
    if (!ready) return
    setBusy(true)
    setProblem(null)
    try {
      await installed(cli)
      await boxPost('clis/setToken', { cli, host: host.trim(), token: token.trim() })
      setToken('')
      setOpen(false)
      onChange()
    } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  const other = clis.find((c) => c.id === cli)?.authed
  return (
    <SettingsGroup title={t('Eigener Server oder Zugangstoken')} testID="code-token">
      <SettingRow label={t('Mit einem Token anmelden')} description={t('Für ein eigenes GitLab oder GitHub, oder wenn du dich nicht im Browser anmelden möchtest.')}>
        <Button size="sm" variant="outline" onPress={() => setOpen(!open)} testID="token-open"><Text>{open ? t('Abbrechen') : t('Öffnen')}</Text></Button>
      </SettingRow>
      {open && (
        <View className="gap-3 p-4">
          <Segmented fit value={cli} options={[{ id: 'glab', label: 'GitLab' }, { id: 'gh', label: 'GitHub' }]} onChange={(v) => { setCli(v); setHost(undefined) }} />
          <Input value={host} onChangeText={setHost} autoCapitalize="none" autoCorrect={false} inputMode="url" placeholder="gitlab.example.com" accessibilityLabel={t('Adresse des Servers')} testID="token-host" />
          <Input value={token} onChangeText={setToken} onSubmitEditing={save} secureTextEntry autoCapitalize="none" autoComplete="off" placeholder={t('Zugangstoken')} accessibilityLabel={t('Zugangstoken')} testID="token-value" />
          <Text className="text-xs text-muted-foreground">{other ? t('Ersetzt die Anmeldung, die es dort schon gibt.') : t('Bleibt auf deiner Agentbox und wird nicht wieder angezeigt.')}</Text>
          {!!problem && <Problem text={problem} />}
          <Button size="sm" className="self-start" disabled={!ready} onPress={save} testID="token-save">{busy && <Spinner tone="primary-foreground" />}<Text>{busy ? t('Wird geprüft …') : t('Speichern')}</Text></Button>
        </View>
      )}
    </SettingsGroup>
  )
}
