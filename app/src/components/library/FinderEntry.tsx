// One app or skill: what it is, how it is doing, who may use it, and the way to connect, install or remove it. What nobody
// checked shows its source and needs a yes first; the box refuses it without one too.
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { CircleAlert, CircleCheck, KeyRound, Plug, ShieldAlert, WandSparkles } from 'lucide-react-native'
import { BoxBrowser, openBoxBrowser } from '@/components/setup/BoxBrowser'
import { Loading, Problem } from '@/components/setup/kit'
import { useSignIn } from '@/components/setup/use-sign-in'
import { Markdown } from '@/components/Markdown'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, tryBox, useBox, type LoginFlow } from '@/lib/box-api'
import { servedByBox } from '@/lib/box-setup'
import { confirm } from '@/lib/confirm'
import { check, install, NotInstalled, toolLabel, uninstall, WEBSITE, type Connection, type FinderKind, type FoundDetail, type Target } from '@/lib/finder'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { EntryMark, Fact, Folded, Group, Installs, StateMark, TrustMark } from './finder-parts'
import { Agree, KeyFields, UsedBy, filled, useEverybody } from './finder-fields'

const TOOLS_SHOWN = 8

export function FinderEntry({ id, kind, connection, onChange, onInstalled, onRemoved, onWebsite }: {
  id: string; kind: FinderKind; connection?: Connection; onChange: () => Promise<void>; onInstalled?: (id: string) => void; onRemoved: () => void; onWebsite: (url: string) => void
}) {
  const { data, error, reload } = useBox<FoundDetail>('catalog/look', { id })
  const { everybody, loaded } = useEverybody()
  if (!data || !loaded) return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Loading text={kind === 'skills' ? t('Die Fähigkeit wird geholt, damit du sie lesen kannst …') : undefined} />
  return <Entry entry={data} everybody={everybody} connection={connection} onInstalled={onInstalled} onChange={async () => { await Promise.all([reload(), onChange()]) }} onRemoved={async () => { await onChange(); onRemoved() }} onWebsite={onWebsite} />
}

function Entry({ entry, everybody, connection, onChange, onInstalled, onRemoved, onWebsite }: { entry: FoundDetail; everybody: ReturnType<typeof useEverybody>['everybody']; connection?: Connection; onChange: () => Promise<void>; onInstalled?: (id: string) => void; onRemoved: () => void; onWebsite: (url: string) => void }) {
  const { id, name, keys, installed, agentsOnly } = entry
  const isSkill = entry.kind === 'skill'
  const demo = useStore((s) => s.demo)
  const [targets, setTargets] = useState<Target[]>(entry.targets)
  const [values, setValues] = useState<Record<string, string>>({})
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ text: string; details?: string } | null>(null)

  const update = installed && !!entry.version && !!entry.installedVersion && entry.version !== entry.installedVersion
  const fresh = !installed || update
  const asksYes = fresh && !!entry.accept
  const state = connection?.state
  const signsIn = entry.signIn || state === 'login'
  const needsKeys = keys.length > 0 && (!installed || state === 'key')
  // A service that only knows an app the owner registered sends its answer to the box itself, not to this address.
  // Claude Code waits for its answer on the box as well.
  const inOwnBrowser = entry.viaCloud || (!agentsOnly && (demo || servedByBox()) && !(entry.signIn && keys.length > 0))
  const website = installed || entry.viaCloud || agentsOnly ? undefined : WEBSITE[id]
  const ready = !busy && (!asksYes || agreed) && (!needsKeys || keys.every((k) => !k.required || values[k.name]?.trim()))

  const fail = (e: unknown) => {
    setBusy(null)
    setProblem(e instanceof NotInstalled ? { text: t('{name} ließ sich nicht einrichten.', { name }), details: e.message } : { text: errorText(e) })
  }
  const prepare = async () => {
    if (!fresh && !needsKeys) return
    await install({ id, accept: asksYes ? entry.accept : null, env: needsKeys ? filled(values) : undefined, targets: installed ? undefined : targets })
    setValues({})
  }
  // Only a real answer of the service counts as connected.
  const ask = async () => {
    setBusy(t('{name} wird nach einer Antwort gefragt …', { name }))
    try {
      const { state: now } = await check(id)
      await onChange()
      setBusy(null)
      if (now === 'connected') onInstalled?.(id)
    } catch (e) { fail(e) }
  }
  const signIn = useSignIn(id, async () => {
    try { await prepare() } catch (e) { fail(e); throw e }
    await onChange()
    return boxPost<LoginFlow>('toolkit/connect', { id, ...(inOwnBrowser && !entry.viaCloud && { origin: location.origin }) })
  }, ask)

  const go = async () => {
    setProblem(null)
    if (signsIn && state !== 'connected' && state !== 'error') {
      if (!inOwnBrowser) openBoxBrowser()
      signIn.begin(inOwnBrowser)
      return
    }
    setBusy(isSkill ? t('{name} wird installiert …', { name }) : t('{name} wird vorbereitet …', { name }))
    try {
      await prepare()
      if (isSkill) { await onChange(); setBusy(null); onInstalled?.(id) } else await ask()
    } catch (e) { fail(e) }
  }
  const choose = async (next: Target[]) => {
    setTargets(next)
    if (installed && !(await tryBox(boxPost('toolkit/setTargets', { id, targets: next })))) setTargets(targets)
  }
  const signOut = async () => {
    if (!(await confirm(t('Von {name} abmelden?', { name }), agentsOnly ? t('Deine Coding Agents können {name} dann nicht mehr benutzen, bis du dich wieder anmeldest.', { name }) : t('Ace und deine Agents können {name} dann nicht mehr benutzen, bis du dich wieder anmeldest.', { name }), t('Abmelden')))) return
    setBusy(t('Du wirst abgemeldet …'))
    await tryBox(boxPost('toolkit/signOut', { id }))
    await ask()
  }
  const remove = async () => {
    if (!(await confirm(t('{name} entfernen?', { name }), t('Ace und deine Agents können es dann nicht mehr benutzen. Du kannst es jederzeit wieder hinzufügen.'), t('Entfernen')))) return
    setBusy(t('{name} wird entfernt …', { name }))
    try { await uninstall(id); onRemoved() } catch (e) { fail(e) }
  }

  const waiting = signIn.flow ? null : busy ?? (signIn.busy ? t('{name} wird vorbereitet …', { name }) : null)
  const action = update ? t('Neue Version nehmen') : isSkill ? t('Installieren') : state === 'key' ? t('Speichern und verbinden') : state === 'error' ? t('Nochmal versuchen') : installed && signsIn ? t('Anmelden') : t('Verbinden')
  const canAct = isSkill ? fresh : fresh || state !== 'connected'
  const main = <Button disabled={!ready} onPress={go} testID="entry-action"><Text>{action}</Text></Button>
  const form = <>
    {needsKeys && <KeyFields keys={keys} values={values} onChange={setValues} />}
    {asksYes && <Agree entry={entry} agreed={agreed} onChange={setAgreed} />}
  </>
  return (
    <View className="gap-4" testID={`entry-${id}`}>
      <View className="flex-row items-center gap-3">
        <EntryMark id={id} icon={isSkill ? WandSparkles : Plug} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-touch font-semibold">{name}</Text>
          <View className="flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
            <TrustMark trust={entry.trust} />
            {!!entry.publisher && <Text className="text-meta text-muted-foreground">{t('von {name}', { name: entry.publisher })}</Text>}
            {entry.installs !== null && <Installs count={entry.installs} />}
            {state && <StateMark state={busy ? 'checking' : state} />}
          </View>
        </View>
      </View>
      {!!entry.summary && entry.summary !== name && <Text className="text-sm">{entry.summary}</Text>}

      {!!entry.blocked && <Notice icon={ShieldAlert} title={t('Lässt sich noch nicht direkt verbinden')} testID="entry-blocked"><Text className="text-sm">{entry.blocked}</Text></Notice>}
      {!waiting && state === 'connected' && <Notice tone="success" icon={CircleCheck} title={t('{name} ist verbunden und hat geantwortet.', { name })} testID="entry-connected" />}
      {!waiting && state === 'login' && !signIn.flow && <Notice tone="warning" icon={KeyRound} title={t('Die Anmeldung fehlt oder ist abgelaufen.')} testID="entry-login"><Text className="text-sm">{!agentsOnly ? t('Bis dahin können Ace und deine Agents {name} nicht benutzen.', { name }) : connection?.message ? t('Es fehlt noch das Claude Konto „{account}“. Jedes Konto meldet sich einzeln an.', { account: connection.message }) : t('Bis dahin können deine Coding Agents {name} nicht benutzen.', { name })}</Text></Notice>}
      {!waiting && state === 'error' && (
        <Notice tone="danger" icon={CircleAlert} title={t('{name} antwortet gerade nicht.', { name })} testID="entry-error">
          {!!connection?.message && <Folded title={t('Details')}><Text selectable className="text-xs">{connection.message}</Text></Folded>}
        </Notice>
      )}

      {!!connection?.tools.length && <Tools tools={connection.tools} />}
      {isSkill && !!entry.text && (
        <Group title={t('Was Ace liest')} testID="entry-text">
          <ScrollView nestedScrollEnabled className="rounded-lg border border-border bg-background" contentContainerClassName="px-3 pb-3 pt-1" style={{ maxHeight: 280 }}><Markdown text={entry.text.replace(/^---\n[\s\S]*?\n---\n?/, '')} /></ScrollView>
          {entry.files.length > 1 && <Text className="text-xs text-muted-foreground">{t('Dazu gehören {n} weitere Dateien. Welche, steht unter Details.', { n: entry.files.length - 1 })}</Text>}
        </Group>
      )}
      {agentsOnly && <Text className="text-sm text-muted-foreground" testID="entry-agents-only">{t('{name} lässt nur Programme zu, die es selbst freigegeben hat. Claude Code gehört dazu, deshalb können deine Coding Agents es benutzen. Für Ace melde dich im Browser deiner Agentbox an.', { name })}</Text>}
      {!entry.blocked && !agentsOnly && !(website && !installed) && <UsedBy everybody={everybody} value={targets} onChange={choose} disabled={!!busy} />}

      {website ? <>
        <Text className="text-sm text-muted-foreground">{t('Am einfachsten meldest du dich im Browser deiner Agentbox bei {name} an. Ace benutzt es dann dort.', { name })}</Text>
        <Button className="self-start" onPress={() => onWebsite(website)} testID="entry-website"><Text>{t('Im Browser anmelden')}</Text></Button>
        {!entry.blocked && <Folded title={t('Mit einer eigenen App verbinden')} testID="entry-own-app"><View className="gap-4">{form}<UsedBy everybody={everybody} value={targets} onChange={choose} />{main}</View></Folded>}
      </> : !entry.blocked && canAct && form}
      {entry.viaCloud && state !== 'connected' && <Text className="text-sm text-muted-foreground" testID="entry-shared">{t('Danach kann jeder, der Zugang zu dieser Agentbox hat, {name} über Ace benutzen. Bevor Ace dort etwas ändert, fragt er dich.', { name })}</Text>}

      {!!problem && <Notice tone="danger" icon={CircleAlert} title={problem.text} testID="entry-problem">{!!problem.details && <Folded title={t('Details')}><Text selectable className="text-xs">{problem.details}</Text></Folded>}</Notice>}
      {!problem && !!signIn.problem && <Problem text={signIn.problem} />}
      {!!waiting && <Loading text={waiting} />}
      {!!signIn.flow && (
        <View className="gap-3" testID="entry-signing-in">
          <View className="flex-row items-center gap-2.5" role="status"><Spinner /><Text className="flex-1 text-sm">{inOwnBrowser ? t('Erlaube es bei {name} im neuen Tab. Ich merke, wenn du fertig bist.', { name }) : t('Stimm im Browser deiner Agentbox zu. Ich merke, wenn du fertig bist.')}</Text></View>
          {!inOwnBrowser && <BoxBrowser />}
          <View className="flex-row flex-wrap gap-2">
            {inOwnBrowser && <Button size="sm" variant="outline" onPress={signIn.openPage}><Text>{t('Seite noch einmal öffnen')}</Text></Button>}
            <Button size="sm" variant="ghost" onPress={signIn.cancel} testID="entry-cancel"><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>
          </View>
        </View>
      )}
      {!waiting && !signIn.flow && (
        <View className="flex-row flex-wrap items-center gap-2">
          {!website && !entry.blocked && canAct && main}
          {(agentsOnly || (entry.viaCloud && !installed)) && !!WEBSITE[id] && <Button variant="outline" onPress={() => onWebsite(WEBSITE[id])} testID="entry-website"><Text>{agentsOnly ? t('Für Ace im Browser anmelden') : t('Im Browser anmelden')}</Text></Button>}
          {installed && state === 'connected' && connection?.signIn && <Button variant="outline" onPress={signOut} testID="entry-sign-out"><Text>{t('Abmelden')}</Text></Button>}
          {(installed || !!connection) && <Button variant="ghost" onPress={remove} testID="entry-remove"><Text className="text-destructive">{t('Entfernen')}</Text></Button>}
        </View>
      )}
      <Folded title={t('Details')} testID="entry-details">
        <View className="gap-1.5">
          <Fact label={t('Anbieter')} value={entry.publisher} />
          <Fact label={isSkill ? t('Quelle') : /^https?:/.test(entry.runs ?? '') ? t('Adresse') : t('Programm')} value={entry.runs} />
          <Fact label={t('Version')} value={entry.installedVersion ?? entry.version} />
          {update && <Fact label={t('Neue Version')} value={entry.version} />}
          <Fact label={t('Dateien')} value={entry.files.join(', ') || null} />
        </View>
      </Folded>
    </View>
  )
}

function Tools({ tools }: { tools: string[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? tools : tools.slice(0, TOOLS_SHOWN)
  return (
    <Group title={t('Was Ace damit kann')} testID="entry-tools">
      <View className="flex-row flex-wrap gap-1.5">
        {shown.map((tool) => <View key={tool} className="rounded-md bg-muted px-2 py-1"><Text className="text-xs">{toolLabel(tool)}</Text></View>)}
        {tools.length > shown.length && <Button size="sm" variant="ghost" onPress={() => setAll(true)}><Text className="text-muted-foreground">{t('{n} weitere zeigen', { n: tools.length - shown.length })}</Text></Button>}
      </View>
    </Group>
  )
}
