// Settings → Skills, at the end: the command line programs Ace and the coding agents may use, and signing in to them.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Plus, SquareTerminal } from 'lucide-react-native'
import { EntryMark, Row } from '@/components/library/finder-parts'
import { OwnProgram } from '@/components/programs/OwnProgram'
import { ProgramPanel } from '@/components/programs/ProgramPanel'
import { ProgramState } from '@/components/programs/ProgramState'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxGet, boxPost, tryBox, useBox, type CatalogHit, type ToolkitState } from '@/lib/box-api'
import { boxText } from '@/lib/box-text'
import { confirm } from '@/lib/confirm'
import { lang, t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { isOwner, knowsSetup } from '@/lib/program-setup'
import type { Program } from '@/lib/programs'
import { toast } from '@/lib/store'
import { SettingRow, SettingsGroup } from '../parts'
import { Waiting } from './SetupWidget'

const LIMIT = 50
const SHOWN = 5

export function CliTools() {
  const [polling, setPolling] = useState(false)
  const every = polling ? 1500 : undefined
  const toolkit = useBox<ToolkitState>('toolkit/get', undefined, every)
  const programs = useBox<Program[]>('programs/list', undefined, every)
  const [text, setText] = useState('')
  const q = text.trim()
  const [hits, setHits] = useState<CatalogHit[]>()
  const [names, setNames] = useState<Record<string, CatalogHit>>({})
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const owner = isOwner(useMe())
  const run = toolkit.data?.run
  const isChecking = !!programs.data?.some((p) => p.signIn?.state === 'checking')
  useEffect(() => { setPolling(!!run || isChecking) }, [!!run, isChecking])
  useEffect(() => {
    let gone = false
    const timer = setTimeout(() => {
      boxGet<CatalogHit[]>('catalog/search', { q, kind: 'cli', limit: LIMIT }).then((list) => {
        if (gone) return
        setHits(list)
        setNames((known) => ({ ...known, ...Object.fromEntries(list.map((h) => [h.id, h])) }))
      }, () => { if (!gone) setHits([]) })
    }, q ? 250 : 0)
    return () => { gone = true; clearTimeout(timer) }
  }, [q])
  if (toolkit.old) return null
  if (!toolkit.data || !hits || !(programs.data || programs.old)) return <Waiting error={toolkit.error ?? programs.error} reload={() => { toolkit.reload(); programs.reload() }} />
  const { clis } = toolkit.data.installed
  // A box from before the sign in only knows which ones there are.
  const list = programs.data ?? clis.map((id): Program => ({ id, name: names[id]?.name ?? id.slice(4), summary: names[id]?.summary ?? '', trust: 'verified', version: null, newVersion: null, signIn: null, flow: null }))
  const failed = toolkit.data.issues.filter((i) => i.id.startsWith('cli.') && !clis.includes(i.id))
  const reload = async () => { await Promise.all([toolkit.reload(), programs.reload()]) }
  const apply = async (input: { add: string[]; remove?: string[]; accept?: Record<string, string> }) => { await boxPost('toolkit/apply', input); await reload() }
  const remove = async ({ id, name }: Program) => {
    if (!(await confirm(t('{name} entfernen?', { name }), t('Ace und deine Agents können es dann nicht mehr benutzen. Du kannst es jederzeit wieder hinzufügen.'), t('Entfernen')))) return
    setOpen(null)
    await tryBox(apply({ add: [], remove: [id] }))
  }
  const chosen = list.find((p) => p.id === open)
  // A box with ADR 0030 takes more than npm: it sends the setup of each program along.
  const anySource = knowsSetup(programs.data)
  // Services first: they are what somebody looks for here.
  const offered = hits.filter((h) => !clis.includes(h.id)).sort((a, b) => Number(b.needsAuth) - Number(a.needsAuth))
  const shown = q || all ? offered : offered.slice(0, SHOWN)
  return (
    <>
      <SettingsGroup title={t('Programme')} description={t('Damit arbeiten Ace und deine Coding Agents auf der Agentbox, zum Beispiel mit Infisical oder Vercel. Eine Anmeldung gilt für die ganze Agentbox.')} testID="cli-tools">
        {run && <SettingRow label={<View className="flex-row items-center gap-2.5"><Spinner /><Text className="flex-1 text-sm">{t('Wird eingerichtet, {done} von {total}', { done: run.done, total: run.total })}</Text></View>} testID="tools-run" />}
        {failed.map((i) => <SettingRow key={i.id} label={i.name} description={boxText(i.message, lang)}><Button size="sm" variant="outline" onPress={() => tryBox(apply({ add: [i.id] }))}><Text>{t('Nochmal versuchen')}</Text></Button></SettingRow>)}
        {list.map((p) => (
          <View key={p.id} className="px-3 py-0.5">
            <Row mark={<EntryMark id={p.id} icon={SquareTerminal} />} title={p.name} note={p.signIn ? <ProgramState program={p} /> : p.summary} onPress={() => setOpen(p.id)} testID={`tool-${p.id}`}
              button={p.signIn?.state === 'out' ? <Button size="sm" variant="outline" accessibilityLabel={t('Bei {name} anmelden', { name: p.name })} onPress={() => setOpen(p.id)} testID="tool-sign-in"><Text>{t('Anmelden')}</Text></Button> : undefined} />
          </View>
        ))}
        <View className="gap-3 p-4">
          <Input value={text} onChangeText={setText} maxLength={200} autoCorrect={false} placeholder={t('Programm suchen')} accessibilityLabel={t('Programm suchen')} testID="tools-search" />
          {!!q && !offered.length && <Text className="text-sm text-muted-foreground">{t('Nichts gefunden zu „{q}“.', { q })}</Text>}
        </View>
        {shown.map((h) => (
          <SettingRow key={h.id} label={h.name} description={h.summary} testID={`tool-${h.id}`}>
            <Button size="sm" variant="outline" disabled={!!run} accessibilityLabel={t('{name} hinzufügen', { name: h.name })} onPress={() => tryBox(apply({ add: [h.id] }))} testID="tool-add"><Text>{t('Hinzufügen')}</Text></Button>
          </SettingRow>
        ))}
        {offered.length > shown.length && <Button size="sm" variant="ghost" className="m-2 self-start" onPress={() => setAll(true)} testID="tools-all"><Text className="text-muted-foreground">{t('{n} weitere zeigen', { n: offered.length - shown.length })}</Text></Button>}
        {programs.data && owner && <SettingRow label={t('Nicht dabei?')} description={anySource ? t('Du kannst jedes Programm aus seiner Anleitung hinzufügen: von npm, PyPI, GitHub oder der Seite des Anbieters.') : t('Du kannst jedes Programm nehmen, das bei npm liegt.')}><Button size="sm" variant="ghost" onPress={() => setOpen('own')} testID="tool-own"><Icon as={Plus} size={14} /><Text>{t('Eigenes Programm')}</Text></Button></SettingRow>}
      </SettingsGroup>
      {chosen && <ProgramPanel key={chosen.id} program={chosen} onClose={() => setOpen(null)} onChange={reload} onUpdate={() => { setOpen(null); tryBox(apply({ add: [chosen.id] })) }} onRemove={() => remove(chosen)} />}
      {open === 'own' && <OwnProgram anySource={anySource} onClose={() => setOpen(null)} onAdd={async ({ id, name, accept }) => { await apply({ add: [id], accept: { [id]: accept } }); setOpen(null); toast(t('{name} wird installiert …', { name }), 'success') }} />}
    </>
  )
}
