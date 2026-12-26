// One skill, tool or service of the box's catalog: add, sign in or give its key, and remove.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check } from 'lucide-react-native'
import { Connector } from '@/components/setup/StepApps'
import { Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxGet, boxPost, errorText, tryBox, type CatalogHit, type ToolkitState } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { SettingRow } from '../parts'

/** What an item asks for, e.g. an API key; the box keeps it encrypted and never shows it again. */
type Value = { name: string; secret: boolean; required?: boolean; help_url?: string; description?: string }
export type Item = Pick<CatalogHit, 'id' | 'name' | 'summary'> & { detail?: { auth?: { type: string }; env?: Value[] } }

let known: Record<string, Item> = {}
/** The catalog's entries of these ids; a missing one is still loading, or not in the catalog any more. */
export function useItems(ids: string[]) {
  const [items, setItems] = useState(known)
  const key = ids.join()
  useEffect(() => {
    setItems(known) // another list may have loaded them meanwhile
    for (const id of key.split(',').filter((x) => x && !known[x])) {
      boxGet<Item>('catalog/get', { id }).then((item) => { known = { ...known, [id]: item }; setItems(known) }, () => {})
    }
  }, [key])
  return items
}

/** The service one signs in to; `open` once its sign in runs. The page keeps it, because a service moves from the catalog
 *  to the installed ones in the middle of it. */
export type Signing = { id: string; open: boolean } | null
export type ToolRowProps = { toolkit: ToolkitState; onChange: () => Promise<void>; signing: Signing; setSigning: (s: Signing) => void }

export function ToolRow({ item, toolkit, onChange, signing, setSigning }: { item: Item } & ToolRowProps) {
  const [form, setForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const { id, name, summary, detail } = item
  const signIn = signing?.id === id
  const startSignIn = () => setSigning({ id, open: false })
  const { skills, mcps, clis } = toolkit.installed
  const installed = [...skills, ...mcps, ...clis].includes(id)
  const issue = toolkit.issues.find((i) => i.id === id)
  const values = detail?.env ?? []
  const asks = values.some((v) => v.required !== false)
  const oauth = detail?.auth?.type === 'oauth'
  const connected = toolkit.connected.includes(id)

  const apply = async (input: { add?: string[]; remove?: string[] }) => {
    setBusy(true)
    if (await tryBox(boxPost('toolkit/apply', { add: [], ...input }))) await onChange()
    setBusy(false)
  }
  const add = () => (asks ? setForm(true) : oauth ? startSignIn() : apply({ add: [id] }))
  const remove = async () => {
    if (await confirm(t('{name} entfernen?', { name }), t('Ace und deine Agents können es dann nicht mehr benutzen. Du kannst es jederzeit wieder hinzufügen.'), t('Entfernen'))) apply({ remove: [id] })
  }
  const state = issue ? (issue.state === 'waiting' ? t('Wartet auf einen Schlüssel oder eine Anmeldung') : t('Ließ sich nicht einrichten')) : installed && oauth ? (connected ? t('Verbunden') : t('Noch nicht angemeldet')) : null
  return (
    <View testID={`tool-${id}`}>
      <SettingRow
        stack
        label={name}
        description={<>
          {!!state && (connected && !issue
            ? <View className="flex-row items-center gap-1"><Icon as={Check} size={12} tone="success" /><Text className="text-xs">{state}</Text></View>
            : <Text className="text-xs text-warning-foreground">{state}</Text>)}
          {!!summary && <Text className="text-xs text-muted-foreground" numberOfLines={2}>{summary}</Text>}
        </>}
      >
        <View className="flex-row flex-wrap items-center gap-2">
          {busy && <Spinner />}
          {installed || issue ? (
            <>
              {issue && !asks && !oauth && <Button size="sm" variant="outline" disabled={busy} onPress={() => apply({ add: [id] })} testID="tool-retry"><Text>{t('Nochmal versuchen')}</Text></Button>}
              {asks && !form && <Button size="sm" variant="outline" disabled={busy} accessibilityLabel={t('{name}: Schlüssel eingeben', { name })} onPress={() => setForm(true)} testID="tool-key"><Text>{installed ? t('Schlüssel ändern') : t('Schlüssel eingeben')}</Text></Button>}
              {oauth && !connected && !signIn && !form && (installed || !asks) && <Button size="sm" variant="outline" disabled={busy} accessibilityLabel={t('{name} verbinden', { name })} onPress={() => startSignIn()} testID="tool-connect"><Text>{t('Verbinden')}</Text></Button>}
              <Button size="sm" variant="ghost" disabled={busy} accessibilityLabel={t('{name} entfernen', { name })} onPress={remove} testID="tool-remove"><Text className="text-muted-foreground">{t('Entfernen')}</Text></Button>
            </>
          ) : !form && !signIn && <Button size="sm" variant="outline" disabled={busy || !detail} accessibilityLabel={t('{name} hinzufügen', { name })} onPress={add} testID="tool-add"><Text>{t('Hinzufügen')}</Text></Button>}
        </View>
      </SettingRow>
      {form && <ValuesForm id={id} values={values} onClose={() => setForm(false)} onSaved={async () => { setForm(false); await onChange() }} />}
      {signIn && !connected && <View className="px-4 pb-4"><SignIn item={item} toolkit={toolkit} onChange={onChange} open={signing.open} setSigning={setSigning} /></View>}
    </View>
  )
}

/** The same sign in as in the setup; it installs the service first where it is missing. */
function SignIn({ item, toolkit, onChange, open, setSigning }: { item: Item; open: boolean } & Omit<ToolRowProps, 'signing'>) {
  const hit: CatalogHit = { ...item, kind: 'mcp', needsAuth: true, reason: null, installed: toolkit.installed.mcps.includes(item.id) }
  return (
    <View className="gap-2">
      <Connector item={hit} toolkit={toolkit} reload={onChange} open={open} disabled={false} setOpen={(on) => setSigning({ id: item.id, open: on })} />
      {!open && <Button size="sm" variant="ghost" className="self-start" onPress={() => setSigning(null)}><Text className="text-muted-foreground">{t('Schließen')}</Text></Button>}
    </View>
  )
}

function ValuesForm({ id, values, onSaved, onClose }: { id: string; values: Value[]; onSaved: () => Promise<void>; onClose: () => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const filled = Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))
  const ready = values.every((v) => v.required === false || filled[v.name]) && !busy
  const save = async () => {
    setBusy(true)
    setProblem(null)
    try { await boxPost('toolkit/apply', { add: [id], env: { [id]: filled } }); await onSaved() } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-3 px-4 pb-4" testID="tool-form">
      {values.map((v) => (
        <View key={v.name} className="gap-1.5">
          <View className="flex-row items-baseline gap-2">
            <Text className="flex-1 text-sm font-medium">{valueName(v.name)}{v.required === false ? ` ${t('(freiwillig)')}` : ''}</Text>
            {!!v.help_url && <Pressable accessibilityRole="link" hitSlop={8} onPress={() => openExternal(v.help_url!)}><Text className="text-xs text-primary">{t('Wo finde ich das?')}</Text></Pressable>}
          </View>
          <Input value={typed[v.name] ?? ''} onChangeText={(text) => setTyped({ ...typed, [v.name]: text })} secureTextEntry={v.secret} autoCapitalize="none" autoCorrect={false} autoComplete="off" accessibilityLabel={valueName(v.name)} testID={`tool-value-${v.name}`} />
          {!!v.description && <Text className="text-xs text-muted-foreground">{v.description}</Text>}
        </View>
      ))}
      <Text className="text-xs text-muted-foreground">{t('Bleibt auf deiner Agentbox und wird nicht wieder angezeigt.')}</Text>
      {!!problem && <Problem text={problem} />}
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" disabled={!ready} onPress={save} testID="tool-save">{busy && <Spinner tone="primary-foreground" />}<Text>{t('Speichern')}</Text></Button>
        <Button size="sm" variant="ghost" onPress={onClose}><Text>{t('Abbrechen')}</Text></Button>
      </View>
    </View>
  )
}

/** "POSTHOG_API_KEY" → "Posthog API Key". */
const valueName = (name: string) => name.split('_').map((w) => (/^(API|URL|ID|URI)$/.test(w) ? w : w[0] + w.slice(1).toLowerCase())).join(' ')
