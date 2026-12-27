// Settings → Skills, at the end: the programs Ace and the coding agents may use in the box's terminal.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxGet, boxPost, tryBox, useBox, type CatalogHit, type ToolkitState } from '@/lib/box-api'
import { boxText } from '@/lib/box-text'
import { confirm } from '@/lib/confirm'
import { lang, t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'
import { Waiting } from './SetupWidget'

const LIMIT = 50

export function CliTools() {
  const [following, setFollowing] = useState(false)
  const { data: toolkit, error, old, reload } = useBox<ToolkitState>('toolkit/get', undefined, following ? 1500 : undefined)
  const [text, setText] = useState('')
  const q = text.trim()
  const [hits, setHits] = useState<CatalogHit[]>()
  const [names, setNames] = useState<Record<string, CatalogHit>>({})
  const run = toolkit?.run
  useEffect(() => { if (toolkit) setFollowing(!!run) }, [!!toolkit, !!run])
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
  if (old) return null
  if (!toolkit) return <Waiting error={error} reload={reload} />
  const { clis } = toolkit.installed
  const failed = toolkit.issues.filter((i) => i.id.startsWith('cli.') && !clis.includes(i.id))
  const apply = async (input: { add: string[]; remove?: string[] }) => { if (await tryBox(boxPost('toolkit/apply', input))) await reload() }
  const remove = async (id: string, name: string) => {
    if (await confirm(t('{name} entfernen?', { name }), t('Ace und deine Agents können es dann nicht mehr benutzen. Du kannst es jederzeit wieder hinzufügen.'), t('Entfernen'))) apply({ add: [], remove: [id] })
  }
  const nameOf = (id: string) => names[id]?.name ?? id.slice(4)
  const offered = q ? hits?.filter((h) => !clis.includes(h.id)) : undefined
  return (
    <SettingsGroup title={t('Programme für das Terminal')} testID="cli-tools">
      {run && <SettingRow label={<View className="flex-row items-center gap-2.5"><Spinner /><Text className="flex-1 text-sm">{t('Wird eingerichtet, {done} von {total}', { done: run.done, total: run.total })}</Text></View>} testID="tools-run" />}
      {failed.map((i) => <SettingRow key={i.id} label={i.name} description={boxText(i.message, lang)}><Button size="sm" variant="outline" onPress={() => apply({ add: [i.id] })}><Text>{t('Nochmal versuchen')}</Text></Button></SettingRow>)}
      {clis.map((id) => (
        <SettingRow key={id} label={nameOf(id)} description={names[id]?.summary} testID={`tool-${id}`}>
          <Button size="sm" variant="ghost" accessibilityLabel={t('{name} entfernen', { name: nameOf(id) })} onPress={() => remove(id, nameOf(id))} testID="tool-remove"><Text className="text-muted-foreground">{t('Entfernen')}</Text></Button>
        </SettingRow>
      ))}
      <View className="p-4"><Input value={text} onChangeText={setText} maxLength={200} autoCorrect={false} placeholder={t('Programm suchen')} accessibilityLabel={t('Programm suchen')} testID="tools-search" /></View>
      {offered?.map((h) => (
        <SettingRow key={h.id} label={h.name} description={h.summary} testID={`tool-${h.id}`}>
          <Button size="sm" variant="outline" disabled={!!run} accessibilityLabel={t('{name} hinzufügen', { name: h.name })} onPress={() => apply({ add: [h.id] })} testID="tool-add"><Text>{t('Hinzufügen')}</Text></Button>
        </SettingRow>
      ))}
      {offered && !offered.length && <Text className="p-4 text-sm text-muted-foreground">{t('Nichts gefunden zu „{q}“.', { q })}</Text>}
    </SettingsGroup>
  )
}
