// Settings → Code: where the owner is signed in, the projects on this box, its key and the name in commits.
import { useState } from 'react'
import { KeyRound } from 'lucide-react-native'
import { partOf } from '@/components/setup/parts'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { boxPost, tryBox, useBox, type Cli, type Ssh } from '@/lib/box-api'
import { loadSetup } from '@/lib/box-setup'
import { confirm } from '@/lib/confirm'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'
import { GitIdentityGroup, type Identity } from './GitIdentityGroup'
import { OnBoxPage } from './OnBoxPage'
import { ProjectsGroup, type Project } from './ProjectsGroup'
import { Note, SetupWidget, Waiting } from './SetupWidget'
import { HOSTS, SshKeyGroup } from './SshKeyGroup'
import { TokenGroup } from './TokenGroup'

const CLI_NAME = { gh: 'GitHub', glab: 'GitLab' }

export function CodeSection() {
  const clis = useBox<Cli[]>('clis/status')
  const ssh = useBox<Ssh>('ssh/status')
  const projects = useBox<Project[]>('repos/local')
  const identity = useBox<Identity | null>('git/identity')
  if (clis.old) return <OnBoxPage part="repos" />
  if (!clis.data || !ssh.data || !projects.data) return <Waiting error={clis.error ?? ssh.error ?? projects.error} reload={() => { clis.reload(); ssh.reload(); projects.reload() }} />
  // It comes in with the rest, or everything below it would jump.
  if (identity.data === undefined && !identity.old && !identity.error) return <Waiting reload={identity.reload} />
  const reload = () => { clis.reload(); ssh.reload(); projects.reload(); loadSetup() }
  const signedIn = clis.data.filter((c) => c.authed)
  const keyHosts = signedIn.map((c) => c.host).filter((h) => h === 'github.com' || h === 'gitlab.com')
  return (
    <>
      <SignedInGroup clis={signedIn} bitbucket={ssh.data.registered['bitbucket.org']} onChange={reload} />
      <ProjectsGroup projects={projects.data} onChange={reload} />
      <SetupWidget id="repos" label={t('Projekte oder einen Dienst hinzufügen')} onChange={reload} />
      <SshKeyGroup ssh={ssh.data} signedIn={keyHosts} onChange={(next) => { ssh.setData(next); loadSetup() }} />
      {identity.data !== undefined && <GitIdentityGroup saved={identity.data} onSaved={identity.setData} />}
      <TokenGroup clis={clis.data} onChange={reload} />
      <Note>{partOf('repos').safe}</Note>
    </>
  )
}

function SignedInGroup({ clis, bitbucket, onChange }: { clis: Cli[]; bitbucket: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState(false)
  const [keyLeft, setKeyLeft] = useState<'github.com' | 'gitlab.com' | null>(null)
  const signOut = async (cli: Cli) => {
    const name = CLI_NAME[cli.id]
    if (!(await confirm(t('Von {name} abmelden?', { name }), t('Die Box nimmt auch ihren Schlüssel dort weg. Deine Projekte bleiben hier, aber Agents können nichts mehr holen oder hochladen.'), t('Abmelden')))) return
    setBusy(true)
    const known = cli.id === 'gh' ? 'github.com' : 'gitlab.com'
    // `message`: the key had to stay.
    const done = await tryBox(boxPost<{ message?: string | null }>('clis/signOut', { cli: cli.id, ...(cli.host === known ? {} : { host: cli.host }) }))
    setBusy(false)
    if (!done) return
    setKeyLeft(done.message ? known : null)
    onChange()
  }
  if (!clis.length && !bitbucket && !keyLeft) return null
  return (
    <>
      {(clis.length > 0 || bitbucket) && (
        <SettingsGroup title={t('Verbunden')} testID="code-connected">
          {clis.map((c) => (
            <SettingRow key={c.id} label={CLI_NAME[c.id]} description={[c.user && `@${c.user}`, c.host].filter(Boolean).join(' · ')} testID={`code-${c.id}`}>
              <Button size="sm" variant="ghost" disabled={busy} accessibilityLabel={t('Von {name} abmelden', { name: CLI_NAME[c.id] })} onPress={() => signOut(c)} testID={`code-sign-out-${c.id}`}><Text className="text-destructive">{t('Abmelden')}</Text></Button>
            </SettingRow>
          ))}
          {bitbucket && (
            <SettingRow label="Bitbucket" description={t('Kennt den Schlüssel dieser Box. Zum Trennen löschst du ihn dort.')}>
              <Button size="sm" variant="outline" accessibilityRole="link" onPress={() => openExternal(HOSTS['bitbucket.org'].keys)}><Text>{t('Öffnen')}</Text></Button>
            </SettingRow>
          )}
        </SettingsGroup>
      )}
      {keyLeft && (
        <Notice tone="warning" icon={KeyRound} title={t('Der Schlüssel dieser Box ist noch bei {name}.', { name: HOSTS[keyLeft].name })} testID="code-key-left">
          <Button size="sm" variant="outline" className="self-start" accessibilityRole="link" onPress={() => openExternal(HOSTS[keyLeft].keys)}><Text>{t('Dort löschen')}</Text></Button>
        </Notice>
      )}
    </>
  )
}
