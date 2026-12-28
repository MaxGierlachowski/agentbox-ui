// Where the owner's code is: sign in once at GitHub or GitLab, the box makes its key and adds it there by itself, then
// the projects to bring are picked. They arrive one after the other (lib/clone-run.ts), nobody has to wait for them. Bitbucket has no such sign in: the owner adds the key there by hand.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check, ExternalLink, GitBranch } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { errorText, boxPost, useBox, type Cli, type GitHost, type LoginFlow, type RemoteRepo, type Ssh } from '@/lib/box-api'
import { loadSetup, saveSetup } from '@/lib/box-setup'
import { copyText } from '@/lib/clipboard'
import { arrived, forgetClone, repoName, startClone, useClone, type Clone, type RepoGroup } from '@/lib/clone-run'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { toast, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { RepoGroups } from './RepoGroups'
import { Foot, Later, Loading, Mark, Pick, Problem, Progress, RISE, ROW, Title, toggle, type StepProps } from './kit'
import { useSignIn } from './use-sign-in'

const PROVIDERS = [
  { id: 'github', name: 'GitHub', host: 'github.com', cli: 'gh' },
  { id: 'gitlab', name: 'GitLab', host: 'gitlab.com', cli: 'glab' },
  { id: 'bitbucket', name: 'Bitbucket', host: 'bitbucket.org', cli: null },
] as const
type Provider = (typeof PROVIDERS)[number]
/** So many repositories are shown before one searches. */
const SHOWN = 6

export function StepCode({ onDone, onLater, action }: StepProps) {
  const clis = useBox<Cli[]>('clis/status')
  const ssh = useBox<Ssh>('ssh/status')
  const clone = useClone()
  // Brought and gone on from before: the step starts over.
  const [past] = useState(clone && !clone.running && arrived(clone) === clone.repos.length ? clone : null)
  const [open, setOpen] = useState<Provider | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  if (!clis.data || !ssh.data) return clis.error || ssh.error ? <Problem text={(clis.error || ssh.error)!} action={t('Nochmal versuchen')} onPress={() => { clis.reload(); ssh.reload() }} /> : <Loading />
  const cliOf = (p: Provider) => clis.data!.find((c) => c.id === p.cli)
  const connected = (p: Provider) => (p.cli ? !!cliOf(p)?.authed : ssh.data!.registered['bitbucket.org'])
  const finish = async () => { try { await saveSetup({ completed: ['repos'] }); onDone() } catch (e) { setProblem(errorText(e)) } }
  const refresh = async () => { await Promise.all([clis.reload(), ssh.reload()]); loadSetup() }

  if (clone && clone !== past) return <Arriving clone={clone} problem={problem} onDone={finish} />
  if (open && connected(open)) return <Projects key={open.id} provider={open} user={cliOf(open)?.user ?? null} ssh={ssh.data} onSsh={ssh.setData} onBack={() => setOpen(null)} onDone={finish} action={action} />
  if (open?.cli) return <SignIn key={open.id} provider={open} cli={cliOf(open)} onDone={refresh} onReload={clis.reload} onBack={() => setOpen(null)} />
  if (open) return <Bitbucket ssh={ssh.data} onSsh={(s) => { ssh.setData(s); loadSetup() }} onBack={() => setOpen(null)} />
  const any = PROVIDERS.some(connected)
  return (
    <View className="gap-2.5">
      {PROVIDERS.map((p) => {
        const on = connected(p)
        return (
          <Pressable key={p.id} accessibilityRole="button" testID={`git-${p.id}`} onPress={() => setOpen(p)} className={cn(ROW, 'border-border bg-background active:bg-accent web:hover:bg-muted/50')}>
            <Mark brand={p.id} icon={GitBranch} />
            <Title title={p.name} note={on ? [cliOf(p)?.user && `@${cliOf(p)!.user}`, t('Projekte auswählen')].filter(Boolean).join(' · ') : null} />
            {on ? <Icon as={Check} size={18} tone="success" /> : <Text className="text-sm font-medium text-primary">{t('Verbinden')}</Text>}
          </Pressable>
        )
      })}
      {any ? <Foot action={action ?? t('Weiter@@setup')} onPress={finish} onLater={onLater} /> : onLater && <View className="self-start"><Later onPress={onLater} /></View>}
    </View>
  )
}

/** The projects on their way, each with its own state. */
function Arriving({ clone, problem, onDone }: { clone: Clone; problem: string | null; onDone: () => Promise<void> }) {
  const { repos, running } = clone
  const [busy, setBusy] = useState(false)
  const failed = repos.filter((r) => r.state === 'failed')
  const finish = async () => { setBusy(true); await onDone(); setBusy(false) }
  // Whoever waited for them goes on by themselves.
  useEffect(() => { if (!running && !failed.length) finish().then(forgetClone) }, [running])
  const again = () => startClone(failed.map((r) => r.url), clone.projects).catch((e) => toast(errorText(e), 'error'))
  return (
    <View className="gap-3" testID="git-arriving">
      <Text className="text-sm font-medium">{t('{done} von {total} fertig', { done: arrived(clone), total: repos.length })}</Text>
      <Progress lines={repos.map((r) => ({ text: r.name, done: r.state === 'done', state: r.state }))} />
      {!running && !!failed.length && <Problem text={t('{names} ist nicht angekommen. Versuch es noch einmal, oder mach ohne weiter.', { names: failed.map((r) => r.name).join(', ') })} action={t('Nochmal versuchen')} onPress={again} />}
      {!!problem && <Problem text={problem} />}
      <View className="flex-row flex-wrap items-center gap-2">
        <Foot action={t('Weiter@@setup')} busy={busy} onPress={finish} hint={running ? t('Der Rest kommt von selbst nach.') : undefined} />
        {!running && !!failed.length && <Button variant="ghost" onPress={forgetClone}><Text className="text-muted-foreground">{t('Andere Projekte wählen')}</Text></Button>}
      </View>
    </View>
  )
}

/** The code comes first: GitHub and GitLab ask for it on the page that opens. */
function SignIn({ provider, cli, onDone, onReload, onBack }: { provider: Provider; cli?: Cli; onDone: () => void; onReload: () => void; onBack: () => void }) {
  const signIn = useSignIn(provider.id, () => boxPost<LoginFlow>('clis/authStart', { cli: provider.cli }), onDone)
  const [problem, setProblem] = useState<string | null>(null)
  const installed = !!cli?.installed
  const begin = () => {
    if (cli?.flow) signIn.resume(cli.flow)
    else signIn.begin(false)
  }
  useEffect(() => {
    if (installed) { begin(); return }
    boxPost('toolkit/apply', { add: [`cli.${provider.cli}`] }).catch((e) => setProblem(errorText(e)))
    const timer = setInterval(onReload, 2000)
    return () => clearInterval(timer)
  }, [installed])
  const back = () => { signIn.cancel(); onBack() }
  const { flow } = signIn
  const text = problem ?? signIn.problem
  return (
    <View className="gap-3" testID="git-sign-in">
      {text ? <Problem text={text} action={t('Neu anfangen')} onPress={() => { setProblem(null); signIn.begin(false) }} />
        : !flow?.url ? <Loading text={t('{name} wird vorbereitet …', { name: provider.name })} />
          : (
            <>
              <Text className="text-sm">{t('{name} fragt dich gleich nach diesem Code:', { name: provider.name })}</Text>
              {!!flow.code && <Text selectable className="self-start rounded-lg bg-muted px-4 py-2.5 font-mono text-2xl font-semibold tracking-widest" testID="git-code">{flow.code}</Text>}
              <Button className="self-start" onPress={() => { if (flow.code) copyText(flow.code); signIn.openPage() }} testID="git-open"><Text>{t('Code kopieren und {name} öffnen', { name: provider.name })}</Text><Icon as={ExternalLink} size={15} tone="primary-foreground" /></Button>
              <Loading text={t('Ich warte, bis du dort zugestimmt hast.')} />
            </>
          )}
      <Button variant="ghost" className="self-start" onPress={back} testID="git-cancel"><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>
    </View>
  )
}

function Bitbucket({ ssh, onSsh, onBack }: { ssh: Ssh; onSsh: (s: Ssh) => void; onBack: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const key = ssh.publicKey
  const make = () => { setProblem(null); boxPost<Ssh>('ssh/generate').then(onSsh, (e) => setProblem(errorText(e))) }
  useEffect(() => { if (!key) make() }, [])
  const check = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const next = await boxPost<Ssh>('ssh/check', { host: 'bitbucket.org' })
      if (next.reachable === false) setProblem(t('Bitbucket ist gerade nicht erreichbar. Versuch es gleich noch einmal.'))
      else if (!next.registered['bitbucket.org']) setProblem(t('Bitbucket kennt den Schlüssel noch nicht. Füge ihn dort ein und prüfe noch einmal.'))
      onSsh(next)
    } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  return (
    <View className={cn('gap-3', RISE)} testID="git-bitbucket">
      <Text className="text-sm">{t('Bei Bitbucket fügst du den Schlüssel deiner Agentbox selbst ein. Das machst du nur einmal.')}</Text>
      {key ? (
        <>
          {[t('Kopiere den Schlüssel und öffne Bitbucket.'), t('Wähle dort „Add key“ und füge ihn ein.'), t('Komm zurück und prüfe die Verbindung.')].map((x, i) => (
            <View key={x} className="flex-row items-center gap-2.5"><View className="h-6 w-6 items-center justify-center rounded-full bg-muted"><Text className="text-xs font-semibold">{i + 1}</Text></View><Text className="flex-1 text-sm">{x}</Text></View>
          ))}
          <Text selectable className="rounded-lg bg-muted px-3 py-2.5 font-mono text-xs" numberOfLines={2} testID="git-key">{key}</Text>
          <Button variant="outline" className="self-start" onPress={() => { copyText(key); openExternal('https://bitbucket.org/account/settings/ssh-keys/') }} testID="git-copy-key"><Text>{t('Schlüssel kopieren und Bitbucket öffnen')}</Text><Icon as={ExternalLink} size={15} /></Button>
        </>
      ) : !problem && <Loading text={t('Der Schlüssel wird erstellt …')} />}
      {!!problem && <Problem text={problem} action={key ? undefined : t('Nochmal versuchen')} onPress={make} />}
      <View className="flex-row flex-wrap items-center gap-2">
        {!!key && <Foot action={t('Verbindung prüfen')} busy={busy} onPress={check} testID="git-check" />}
        <Button variant="ghost" onPress={onBack}><Text className="text-muted-foreground">{t('Zurück')}</Text></Button>
      </View>
    </View>
  )
}

/** "git clone git@bitbucket.org:team/app.git" or the page's address → the address to bring it from. */
export const bitbucketUrl = (text: string) => {
  const m = text.trim().match(/bitbucket\.org[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/.*)?$/)
  return m && `git@bitbucket.org:${m[1]}.git`
}

function Projects({ provider, user, ssh, onSsh, onBack, onDone, action }: { provider: Provider; user: string | null; ssh: Ssh; onSsh: (s: Ssh) => void; onBack: () => void; onDone: () => Promise<void>; action?: string }) {
  const host = provider.cli ? (provider.host as GitHost) : null
  const repos = useBox<RemoteRepo[]>(host && 'repos/list', host ? { host } : undefined)
  const local = useBox<{ fullName: string; host: string }[]>('repos/local')
  const [picked, setPicked] = useState<string[]>([])
  const [added, setAdded] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [grouping, setGrouping] = useState(false)
  // An older backend knows one folder per project.
  const canGroup = useStore((s) => !!s.places?.projects.some((p) => p.folders))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const hasKey = ssh.registered[provider.host]
  // The box adds its key right after the sign in; this is for the rare case that it could not.
  const addKey = async () => {
    setProblem(null)
    try { await boxPost('ssh/generate'); onSsh(await boxPost<Ssh>('ssh/register', { host })) } catch (e) { setProblem(errorText(e)) }
  }
  useEffect(() => { if (host && !hasKey) addKey() }, [])
  const finish = async () => { setBusy(true); await onDone(); setBusy(false) }
  const bring = async (projects?: RepoGroup[]) => {
    if (!picked.length) { finish(); return }
    setBusy(true)
    setProblem(null)
    try { await startClone(picked, projects) } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }

  if (grouping) return <RepoGroups repos={picked} busy={busy} problem={problem} onBring={bring} onBack={() => setGrouping(false)} />

  const here = (local.data ?? []).filter((r) => r.host === provider.host).map((r) => r.fullName)
  const all = [...(repos.data ?? [])].sort((a, b) => (b.pushedAt ?? '').localeCompare(a.pushedAt ?? ''))
  const found = all.filter((r) => r.fullName.toLowerCase().includes(filter.trim().toLowerCase()))
  const add = () => { const url = bitbucketUrl(filter); if (url) { setAdded([...new Set([...added, url])]); setPicked([...new Set([...picked, url])]); setFilter('') } }
  return (
    <View className={cn('gap-2.5', RISE)} testID="git-projects">
      <Progress lines={[
        { text: user ? t('Angemeldet bei {name} als @{user}', { name: provider.name, user }) : t('{name} ist verbunden', { name: provider.name }), done: true },
        ...(hasKey || !problem ? [{ text: t('Eigener Schlüssel dieser Agentbox bei {name} hinterlegt', { name: provider.name }), done: hasKey }] : []),
      ]} />
      <Text className="text-sm font-medium">{t('An welchen Projekten arbeitest du?')}</Text>
      {host ? (
        <>
          {all.length > SHOWN && <Input value={filter} onChangeText={setFilter} placeholder={t('Projekt suchen')} accessibilityLabel={t('Projekt suchen')} testID="git-search" />}
          {!repos.data && (repos.error ? <Problem text={repos.error} action={t('Nochmal versuchen')} onPress={repos.reload} /> : <Loading text={t('Deine Projekte werden geladen …')} />)}
          {found.slice(0, SHOWN).map((r) => <Pick key={r.sshUrl} on={r.cloned || picked.includes(r.sshUrl)} disabled={r.cloned} onPress={() => setPicked(toggle(picked, r.sshUrl))} title={r.fullName} note={r.cloned ? t('Schon auf deiner Agentbox') : r.description} testID={`repo-${r.fullName.split('/').pop()}`} />)}
          {!!repos.data && !found.length && <Text className="text-sm text-muted-foreground">{t('Kein Projekt gefunden.')}</Text>}
          {found.length > SHOWN && <Text className="text-xs text-muted-foreground">{t('Und {n} weitere. Such nach dem Namen.', { n: found.length - SHOWN })}</Text>}
        </>
      ) : (
        <>
          <View className="flex-row gap-2"><Input className="min-w-0 flex-1" value={filter} onChangeText={setFilter} onSubmitEditing={add} autoCapitalize="none" autoCorrect={false} placeholder="git@bitbucket.org:team/app.git" accessibilityLabel={t('Adresse des Projekts')} testID="git-address" /><Button variant="outline" disabled={!bitbucketUrl(filter)} onPress={add} testID="git-add"><Text>{t('Hinzufügen')}</Text></Button></View>
          {here.map((name) => <Pick key={name} on disabled onPress={() => {}} title={name} note={t('Schon auf deiner Agentbox')} />)}
          {added.filter((u) => !here.includes(repoName(u))).map((u) => <Pick key={u} on={picked.includes(u)} onPress={() => setPicked(toggle(picked, u))} title={repoName(u)} />)}
        </>
      )}
      {!!problem && <Problem text={problem} action={hasKey ? undefined : t('Schlüssel nochmal hinterlegen')} onPress={addKey} />}
      <View className="flex-row flex-wrap items-center gap-2">
        <Foot action={!picked.length ? here.length || !host ? action ?? t('Weiter@@setup') : t('Ohne Projekt weiter') : picked.length === 1 ? t('Dieses Projekt holen') : t('{n} Projekte holen', { n: picked.length })} busy={busy} onPress={() => bring()} />
        {canGroup && picked.length > 1 && <Button variant="outline" onPress={() => setGrouping(true)} testID="git-group"><Text>{t('Gehören welche zusammen?')}</Text></Button>}
        <Button variant="ghost" onPress={onBack} testID="git-more"><Text className="text-muted-foreground">{t('Anderer Anbieter')}</Text></Button>
      </View>
    </View>
  )
}
