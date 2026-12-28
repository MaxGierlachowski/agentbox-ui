// The Finder's first view: what is connected or installed, the search, what is popular, and the ways for everything else.
import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { CloudOff, FilePlus2, GitBranch, Globe, Plug, PlugZap, Search, WandSparkles } from 'lucide-react-native'
import { Loading, Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Segmented } from '@/components/ui/segmented'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { check, useFound, type Connection, type FittingApp, type FinderKind, type Found } from '@/lib/finder'
import { t } from '@/lib/i18n'
import { writeSkill } from '@/lib/library'
import { tryBox, useBox } from '@/lib/box-api'
import type { FinderView } from './Finder'
import { EntryMark, Group, Installs, Row, StateMark, TrustMark } from './finder-parts'

const FIRST = 5
type Go = (view: FinderView) => void

export function FinderList({ kind, connections, changes, go, fallback, suggest }: { kind: FinderKind; connections: ReturnType<typeof useBox<Connection[]>>; changes: number; go: Go; fallback?: ReactNode; suggest?: boolean }) {
  const apps = kind === 'mcps'
  const [text, setText] = useState('')
  const [all, setAll] = useState(false)
  const found = useFound(kind, text, changes)
  const fitting = useBox<FittingApp[]>(suggest ? 'catalog/fitting' : null)
  const { reload } = fitting
  useEffect(() => { if (changes) reload() }, [changes, reload])
  const q = text.trim()
  if (found.old || connections.old) {
    return fallback ?? <Notice icon={CloudOff} title={t('Deine Agentbox braucht dafür ein Update')} testID="finder-old"><Text className="text-sm">{t('Du findest es in den Einstellungen unter Über.')}</Text></Notice>
  }
  if (!found.hits && !found.error) return <Loading />
  if (apps && !connections.data) return connections.error ? <Problem text={connections.error} action={t('Nochmal versuchen')} onPress={connections.reload} /> : <Loading />
  // A box from before the suggestions has none; the list does without them.
  if (suggest && !fitting.data && !fitting.old && !fitting.error) return <Loading />

  const open = (entry: { id: string; name: string }) => go({ at: 'entry', id: entry.id, name: entry.name })
  const here = new Set(connections.data?.map((c) => c.id))
  const hits = found.hits ?? []
  const suggested = q ? [] : (fitting.data ?? []).filter((f) => !here.has(f.id))
  const installed = apps ? [] : hits.filter((h) => h.installed)
  // A search also shows what is there already, so nobody looks for it in vain.
  const offered = q ? hits : hits.filter((h) => !h.installed && !here.has(h.id) && !suggested.some((s) => s.id === h.id))
  const shown = q || all ? offered : offered.slice(0, FIRST)
  const rest = offered.length - shown.length
  return (
    <View className="gap-4">
      {!!suggested.length && (
        <Group title={t('Das passt zu deiner Arbeit')} testID="finder-fitting">
          {suggested.map((f) => <HitRow key={f.id} hit={f} open={() => open(f)} reason={f.repo ? t('{repo} benutzt es schon.', { repo: f.repo }) : undefined} />)}
        </Group>
      )}
      {!!connections.data?.length && !q && (
        <Group title={t('Deine Apps')} testID="finder-connected">
          {connections.data.map((c) => <ConnectionRow key={c.id} connection={c} open={() => open(c)} reload={connections.reload} />)}
        </Group>
      )}
      <View className="flex-row items-center">
        <Icon as={Search} size={15} tone="muted-foreground" style={{ position: 'absolute', left: 10, zIndex: 1 }} />
        <Input value={text} onChangeText={setText} maxLength={200} autoCorrect={false} autoCapitalize="none" className="min-w-0 flex-1 pl-8 pr-9"
          placeholder={apps ? t('Apps und Dienste suchen') : t('Fähigkeiten suchen')} accessibilityLabel={apps ? t('Apps und Dienste suchen') : t('Fähigkeiten suchen')} testID="finder-search" />
        {found.busy && <View className="absolute right-2.5"><Spinner /></View>}
      </View>
      {found.offline && <Notice icon={CloudOff} title={t('Das öffentliche Verzeichnis antwortet gerade nicht')} testID="finder-offline"><Text className="text-sm">{t('Du siehst nur, was Agentbox selbst anbietet. Was verbunden ist, läuft weiter.')}</Text></Notice>}
      {!!found.error && <Problem text={found.error} action={t('Nochmal versuchen')} onPress={found.reload} />}
      {!!installed.length && !q && !all && (
        <Group title={t('Installiert')} testID="finder-installed">{installed.map((h) => <HitRow key={h.id} hit={h} open={() => open(h)} />)}</Group>
      )}
      {!found.error && (
        <Group
          title={q && found.busy ? t('Sucht …@@finder') : q ? (offered.length === 1 ? t('1 Treffer') : t('{n} Treffer', { n: offered.length })) : apps ? t('Beliebt') : undefined}
          right={!apps && !q && <Segmented value={all ? 'all' : 'popular'} onChange={(v) => setAll(v === 'all')} options={[{ id: 'popular', label: t('Beliebt'), testID: 'finder-popular' }, { id: 'all', label: t('Alle'), testID: 'finder-all' }]} />}
          testID="finder-offered"
        >
          {shown.map((h) => <HitRow key={h.id} hit={h} open={() => open(h)} />)}
          {!!q && !found.busy && !hits.length && <Text className="py-3 text-sm text-muted-foreground" testID="finder-nothing">{t('Nichts gefunden zu „{q}“.', { q })}</Text>}
          {rest > 0 && <Button variant="ghost" size="sm" className="self-start" onPress={() => setAll(true)} testID="finder-more"><Text className="text-muted-foreground">{t('{n} weitere zeigen', { n: rest })}</Text></Button>}
        </Group>
      )}
      <View className="border-t border-border pt-2">
        {apps ? <>
          <Row mark={<EntryMark id="" icon={PlugZap} />} title={t('Eigene Verbindung hinzufügen')} note={t('Mit einer Adresse, einem Programm oder einem Text zum Einfügen')} onPress={() => go({ at: 'own' })} testID="finder-own" />
          <Row mark={<EntryMark id="" icon={Globe} />} title={t('Hat keine Verbindung?')} note={t('Melde dich im Browser deiner Agentbox an. Ace kann die Website dann dort benutzen.')} onPress={() => go({ at: 'website' })} testID="finder-website" />
        </> : <>
          <Row mark={<EntryMark id="" icon={GitBranch} />} title={t('Aus einem Repository holen')} note={t('Mit der Adresse auf GitHub oder GitLab')} onPress={() => go({ at: 'repo' })} testID="finder-repo" />
          <Row mark={<EntryMark id="" icon={FilePlus2} />} title={t('Eigene Fähigkeit schreiben')} note={t('Ein kurzer Text, wie etwas gemacht werden soll')} onPress={writeSkill} testID="finder-write" />
        </>}
      </View>
    </View>
  )
}

export function HitRow({ hit, open, reason }: { hit: Found; open: () => void; reason?: string }) {
  const skill = hit.kind === 'skill'
  return (
    <Row
      testID={`found-${hit.id}`} onPress={open} title={hit.name} note={reason ? `${hit.summary.replace(/\.$/, '')}. ${reason}` : hit.summary}
      mark={<EntryMark id={hit.id} icon={skill ? WandSparkles : Plug} />}
      meta={<><TrustMark trust={hit.trust} />{hit.installs !== null && <Installs count={hit.installs} />}</>}
      button={hit.installed ? undefined : <Button size="sm" variant="outline" onPress={open} accessibilityLabel={skill ? t('{name} ansehen', { name: hit.name }) : t('{name} verbinden', { name: hit.name })}><Text>{skill || hit.blocked ? t('Ansehen') : t('Verbinden')}</Text></Button>}
    />
  )
}

function ConnectionRow({ connection: c, open, reload }: { connection: Connection; open: () => void; reload: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  const again = async () => { setBusy(true); await tryBox(check(c.id)); await reload(); setBusy(false) }
  const act = c.state === 'login' ? { text: t('Anmelden'), onPress: open } : c.state === 'key' ? { text: t('Eingeben'), onPress: open } : c.state === 'error' ? { text: t('Nochmal versuchen'), onPress: again } : null
  return (
    <Row
      testID={`connection-${c.id}`} onPress={open} title={c.name} note={c.summary === c.name ? undefined : c.summary}
      mark={<EntryMark id={c.id} icon={Plug} />} meta={<StateMark state={busy ? 'checking' : c.state} />}
      button={act && !busy ? <Button size="sm" variant="outline" onPress={act.onPress}><Text>{act.text}</Text></Button> : undefined}
    />
  )
}
