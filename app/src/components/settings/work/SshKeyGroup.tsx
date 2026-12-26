// Settings → Code: the key of this box, copying it, making a new one, and what the owner has to do afterwards.
import { useState } from 'react'
import { View } from 'react-native'
import { ArrowUpRight, KeyRound } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Spinner } from '@/components/ui/spinner'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { copyText } from '@/lib/clipboard'
import { confirm } from '@/lib/confirm'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'
import { twoCalls } from './two-calls'

const HOSTS = {
  'github.com': { name: 'GitHub', keys: 'https://github.com/settings/keys' },
  'gitlab.com': { name: 'GitLab', keys: 'https://gitlab.com/-/user_settings/ssh_keys' },
  'bitbucket.org': { name: 'Bitbucket', keys: 'https://bitbucket.org/account/settings/ssh-keys/' },
}
type Host = keyof typeof HOSTS
export type Ssh = { publicKey: string | null; fingerprint: string | null; registered: Record<Host, boolean> }
type Replacement = { done: boolean; confirm: string | null; automatic: Host[]; manual: Host[]; leftover: Host[]; ssh: Ssh }

const names = (hosts: Host[]) => hosts.map((h) => HOSTS[h].name).join(', ')

const askReplace = ({ automatic, manual, leftover }: Replacement) => confirm(
  t('Neuen Schlüssel machen?'),
  [
    t('Der alte Schlüssel wird gelöscht.'),
    automatic.length && t('Von selbst getauscht: {names}', { names: names(automatic) }),
    manual.length && t('Dort trägst du den neuen Schlüssel selbst ein: {names}', { names: names(manual) }),
    leftover.length && t('Dort löschst du den alten Schlüssel selbst: {names}', { names: names(leftover) }),
    t('Hast du den Schlüssel auf eigenen Servern hinterlegt, musst du ihn dort auch austauschen.'),
  ].filter(Boolean).join('\n'),
  t('Neuer Schlüssel'),
)

/** What is left to do after a new key; a host can end up here although the box wanted to swap the key itself. */
function Outcome({ result }: { result: Replacement }) {
  const { automatic, manual, leftover } = result
  const todo = [...new Set([...manual, ...leftover])]
  return (
    <Notice tone={todo.length ? 'warning' : 'success'} icon={KeyRound} title={t('Der neue Schlüssel ist da.')} testID="ssh-outcome">
      {!!automatic.length && <Text className="text-sm">{t('Von selbst getauscht: {names}', { names: names(automatic) })}</Text>}
      {!!manual.length && <Text className="text-sm">{t('Trage den neuen Schlüssel noch ein: {names}', { names: names(manual) })}</Text>}
      {!!leftover.length && <Text className="text-sm">{t('Lösche dort noch den alten Schlüssel: {names}', { names: names(leftover) })}</Text>}
      <Text className="text-xs text-muted-foreground">{t('Denk auch an eigene Server, auf denen du den Schlüssel hinterlegt hast.')}</Text>
      {!!todo.length && (
        <View className="flex-row flex-wrap gap-2">
          {todo.map((h) => <Button key={h} size="sm" variant="outline" accessibilityRole="link" onPress={() => openExternal(HOSTS[h].keys)}><Text>{t('{name} öffnen', { name: HOSTS[h].name })}</Text><Icon as={ArrowUpRight} size={14} /></Button>)}
        </View>
      )}
    </Notice>
  )
}

/** `signedIn`: where the box may add its key by itself. */
export function SshKeyGroup({ ssh, signedIn, onChange }: { ssh: Ssh; signedIn: Host[]; onChange: (ssh: Ssh) => void }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Replacement | null>(null)
  const run = async (change: Promise<Ssh | undefined>) => {
    setBusy(true)
    const next = await change
    setBusy(false)
    if (next) onChange(next)
  }
  const replace = () => run(tryBox(twoCalls<Replacement>('ssh/replace', {}, askReplace)).then((done) => {
    if (done) setResult(done)
    return done?.ssh
  }))
  const missing = ssh.publicKey ? signedIn.filter((h) => !ssh.registered[h]) : []
  return (
    <>
      <SettingsGroup title={t('Schlüssel dieser Box')} testID="ssh-key">
        <SettingRow label={t('SSH Schlüssel')} description={ssh.publicKey ? t('Auf dieser Box gemacht. Der geheime Teil verlässt sie nie.') : t('Wird beim ersten Verbinden von selbst gemacht. Für eigene Server kannst du ihn auch jetzt machen.')} stack>
          <View className="flex-row flex-wrap gap-2">
            {ssh.publicKey
              ? <>
                  <Button size="sm" variant="outline" onPress={() => copyText(ssh.publicKey!)} testID="ssh-copy"><Text>{t('Kopieren')}</Text></Button>
                  <Button size="sm" variant="outline" onPress={replace} disabled={busy} testID="ssh-replace">{busy && <Spinner />}<Text>{t('Neuer Schlüssel')}</Text></Button>
                </>
              : <Button size="sm" variant="outline" onPress={() => run(tryBox(boxPost<Ssh>('ssh/generate')))} disabled={busy} testID="ssh-generate">{busy && <Spinner />}<Text>{t('Schlüssel machen')}</Text></Button>}
          </View>
        </SettingRow>
        {missing.map((host) => (
          <SettingRow key={host} label={t('Fehlt noch bei {name}', { name: HOSTS[host].name })} description={t('Deine Agentbox trägt den Schlüssel dort für dich ein.')}>
            <Button size="sm" variant="outline" disabled={busy} onPress={() => run(tryBox(boxPost<Ssh>('ssh/register', { host })))} testID={`ssh-register-${host}`}><Text>{t('Eintragen')}</Text></Button>
          </SettingRow>
        ))}
      </SettingsGroup>
      {result && <Outcome result={result} />}
    </>
  )
}
