// Settings → Apps and services, Skills: what is installed for Ace and the agents, with its sign in or key, and the
// catalog to add more.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { partOf } from '@/components/setup/parts'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxGet, errorText, useBox, type CatalogHit, type ToolkitState } from '@/lib/box-api'
import { loadSetup, useSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'
import { OnBoxPage } from './OnBoxPage'
import { Note, SetupWidget, Waiting } from './SetupWidget'
import { ToolRow, useItems, type Signing, type ToolRowProps } from './ToolRow'

type Kind = CatalogHit['kind']
const all = (s: ToolkitState['installed']) => [...s.skills, ...s.mcps, ...s.clis]

export function ToolsPage({ part, kinds, title, label, search }: { part: 'accounts' | 'toolkit'; kinds: Kind[]; title: string; label: string; search: string }) {
  const [following, setFollowing] = useState(false)
  const [signing, setSigning] = useState<Signing>(null)
  const { data: toolkit, error, old, reload } = useBox<ToolkitState>('toolkit/get', undefined, following ? 1500 : undefined)
  const run = toolkit?.run
  // While the box installs, the list follows it; after that the cards on the board may be done.
  useEffect(() => {
    if (!toolkit) return
    if (following && !run) loadSetup()
    setFollowing(!!run)
  }, [!!toolkit, !!run])
  const mine = (id: string) => kinds.some((k) => id.startsWith(`${k}.`))
  const installed = toolkit ? all(toolkit.installed).filter(mine) : []
  const stuck = toolkit?.issues.map((i) => i.id).filter((id) => mine(id) && !installed.includes(id)) ?? []
  const ids = [...stuck, ...installed]
  const items = useItems(ids)
  if (old) return <OnBoxPage part={part} />
  if (!toolkit) return <Waiting error={error} reload={reload} />
  const changed = async () => { await reload(); loadSetup() }
  const row = { toolkit, onChange: changed, signing, setSigning }
  return (
    <>
      <SetupWidget id={part} label={label} onChange={changed} />
      <SettingsGroup title={title} testID="tools-installed">
        {run && <SettingRow label={<View className="flex-row items-center gap-2.5"><Spinner /><Text className="flex-1 text-sm">{t('Wird eingerichtet, {done} von {total}', { done: run.done, total: run.total })}</Text></View>} testID="tools-run" />}
        {ids.map((id) => <ToolRow key={id} item={items[id] ?? { id, name: id.slice(id.indexOf('.') + 1), summary: '' }} {...row} />)}
        {!ids.length && !run && <Text className="p-4 text-sm text-muted-foreground">{t('Noch nichts hier.')}</Text>}
      </SettingsGroup>
      <Catalog kinds={kinds} label={search} hidden={ids} row={row} />
      <Note>{partOf(part).safe}</Note>
    </>
  )
}

function Catalog({ kinds, label, hidden, row }: { kinds: Kind[]; label: string; hidden: string[]; row: ToolRowProps }) {
  const roles = (useSetup()?.onboarding?.roles ?? []).join()
  const [text, setText] = useState('')
  const [found, setFound] = useState<{ q: string; hits?: CatalogHit[]; error?: string }>()
  const q = text.trim()
  const kind = kinds.join()
  useEffect(() => {
    if (!q) { setFound(undefined); return }
    let gone = false
    const timer = setTimeout(() => {
      Promise.all(kind.split(',').map((k) => boxGet<CatalogHit[]>('catalog/search', { q, kind: k, limit: 20, ...(roles ? { roles: roles.split(',') } : {}) }))).then(
        (lists) => { if (!gone) setFound({ q, hits: lists.flat() }) },
        (e) => { if (!gone) setFound({ q, error: errorText(e) }) },
      )
    }, 250)
    return () => { gone = true; clearTimeout(timer) }
  }, [q, kind, roles])
  const items = useItems(found?.hits?.map((h) => h.id) ?? [])
  const hits = found?.hits?.filter((h) => !hidden.includes(h.id))
  return (
    <SettingsGroup title={t('Mehr hinzufügen')} testID="tools-catalog">
      <View className="p-4"><Input value={text} onChangeText={setText} maxLength={200} autoCorrect={false} placeholder={label} accessibilityLabel={label} testID="tools-search" /></View>
      {!!q && !hits && (found?.error ? <Text className="p-4 text-sm text-destructive" accessibilityRole="alert">{found.error}</Text> : <View className="p-4"><Spinner /></View>)}
      {hits?.map((hit) => <ToolRow key={hit.id} item={items[hit.id] ?? hit} {...row} />)}
      {hits && !hits.length && <Text className="p-4 text-sm text-muted-foreground">{t('Nichts Neues zu „{q}“ gefunden.', { q: found!.q })}</Text>}
    </SettingsGroup>
  )
}
