// A connection of the owner's own: an address, a program, or a text copied from a README, which only fills the other two.
import { useState } from 'react'
import { View } from 'react-native'
import { CircleAlert, Plus, X } from 'lucide-react-native'
import { Loading } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { errorText } from '@/lib/box-api'
import { addServer, check, NotInstalled, type Target } from '@/lib/finder'
import { t } from '@/lib/i18n'
import { parsePasted, splitCommand, withoutSecrets, type OwnServer, type Pasted } from '@/lib/mcp-paste'
import { Agree, UsedBy, useEverybody } from './finder-fields'
import { Folded } from './finder-parts'
import { Field } from './parts'
import { CodeInput } from './SkillEditor'

type Tab = 'address' | 'program' | 'paste'
type KeyRow = { name: string; value: string }
const EXAMPLE = '{\n  "mcpServers": {\n    "time": {\n      "command": "uvx",\n      "args": ["mcp-server-time"]\n    }\n  }\n}'
const quote = (word: string) => (/\s/.test(word) ? `"${word}"` : word)

export function OwnForm({ onAdded }: { onAdded: (id: string, name: string) => void }) {
  const [tab, setTab] = useState<Tab>('address')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [command, setCommand] = useState('')
  const [keys, setKeys] = useState<KeyRow[]>([])
  const [pasted, setPasted] = useState('')
  const [targets, setTargets] = useState<Target[]>()
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ text: string; details?: string } | null>(null)

  const { everybody, loaded } = useEverybody()
  if (!loaded) return <Loading />

  const found = tab === 'paste' ? parsePasted(pasted) : []
  const [program, ...args] = splitCommand(command)
  const typed: OwnServer | null = tab === 'address'
    ? (/^https?:\/\/[^\s/]+/.test(url.trim()) ? { transport: 'http', url: url.trim() } : null)
    : program ? { transport: 'stdio', command: program, args } : null
  const change = <T,>(set: (value: T) => void) => (value: T) => { set(value); setAgreed(false); setProblem(null) }

  const take = ({ name: called, server, secrets }: Pasted) => {
    setName(called || name)
    setKeys(Object.entries(secrets).map(([k, value]) => ({ name: k, value })))
    if (server.transport === 'http') setUrl(server.url)
    else setCommand([server.command, ...server.args].map(quote).join(' '))
    setTab(server.transport === 'http' ? 'address' : 'program')
    setPasted('')
    setAgreed(false)
  }
  const add = async () => {
    if (!typed) return
    setBusy(true)
    setProblem(null)
    try {
      const { server, secrets } = withoutSecrets(typed)
      const given = keys.filter((k) => k.name.trim()).map((k) => [k.name.trim(), k.value.trim()])
      // `${KEY}` in the address keeps the value typed for it below.
      const values = { ...secrets, ...Object.fromEntries(given) }
      const id = await addServer({ name: name.trim(), server, secrets: values, targets })
      await check(id).catch(() => {})
      onAdded(id, name.trim())
    } catch (e) {
      setProblem(e instanceof NotInstalled ? { text: t('{name} ließ sich nicht einrichten.', { name }), details: e.message } : { text: errorText(e) })
      setBusy(false)
    }
  }
  const ready = !!typed && !!name.trim() && agreed && keys.every((k) => !k.name.trim() || k.value.trim())
  return (
    <View className="gap-4" testID="own-form">
      <View className="flex-row"><Segmented value={tab} onChange={change(setTab)} options={[{ id: 'address', label: t('Adresse'), testID: 'own-address' }, { id: 'program', label: t('Programm'), testID: 'own-program' }, { id: 'paste', label: t('Text einfügen'), testID: 'own-paste' }]} /></View>
      {tab === 'paste' ? (
        <Field label={t('Text aus der Anleitung')} hint={t('Kopiere den Abschnitt mit „mcpServers“ hierher, oder eine Adresse. Schlüssel darin bleiben auf deiner Agentbox.')}>
          <CodeInput testID="own-paste-text" value={pasted} onChangeText={setPasted} placeholder={EXAMPLE} minHeight={180} />
          {found.map((p, i) => <Button key={i} size="sm" variant="outline" className="self-start" onPress={() => take(p)} testID="own-take"><Text>{p.name ? t('{name} übernehmen', { name: p.name }) : t('Übernehmen')}</Text></Button>)}
          {!!pasted.trim() && !found.length && <Text className="text-sm text-muted-foreground" testID="own-unreadable">{t('Darin steckt keine Verbindung, die ich erkenne.')}</Text>}
        </Field>
      ) : (
        <>
          <Field label={t('Name')}><Input value={name} onChangeText={setName} maxLength={60} placeholder={t('Zum Beispiel Wissensdatenbank')} accessibilityLabel={t('Name')} testID="own-name" /></Field>
          {tab === 'address'
            ? <Field label={t('Adresse')} hint={t('Steht in der Anleitung des Dienstes und endet oft auf /mcp.')}><Input value={url} onChangeText={change(setUrl)} placeholder="https://" autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('Adresse')} testID="own-url" /></Field>
            : <Field label={t('Befehl')} hint={t('Das Programm läuft auf deiner Agentbox, zum Beispiel uvx mcp-server-time.')}><Input value={command} onChangeText={change(setCommand)} autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('Befehl')} testID="own-command" /></Field>}
          <Keys tab={tab} rows={keys} onChange={setKeys} />
          <UsedBy everybody={everybody} value={targets} onChange={setTargets} disabled={busy} />
          {typed && <Agree entry={{ kind: 'mcp', runs: tab === 'address' ? withoutSecrets(typed).server.transport === 'http' ? url.trim().split('?')[0] : null : program, publisher: null }} agreed={agreed} onChange={setAgreed} />}
          {!!problem && <Notice tone="danger" icon={CircleAlert} title={problem.text} testID="own-problem">{!!problem.details && <Folded title={t('Details')}><Text selectable className="text-xs">{problem.details}</Text></Folded>}</Notice>}
          {busy ? <Loading text={t('{name} wird eingerichtet und gefragt …', { name })} /> : <Button className="self-start" disabled={!ready} onPress={add} testID="own-add"><Text>{t('Prüfen und verbinden')}</Text></Button>}
        </>
      )}
    </View>
  )
}

function Keys({ tab, rows, onChange }: { tab: Tab; rows: KeyRow[]; onChange: (rows: KeyRow[]) => void }) {
  const set = (i: number, patch: Partial<KeyRow>) => onChange(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)))
  return (
    <Field label={t('Schlüssel')} hint={rows.length ? t('Bleibt auf deiner Agentbox und wird nicht wieder angezeigt.') : t('Nur wenn die Anleitung einen verlangt.')}>
      {rows.map((r, i) => (
        <View key={i} className="flex-row items-center gap-1.5">
          <Input value={r.name} onChangeText={(name) => set(i, { name })} placeholder={tab === 'address' ? 'Authorization' : 'API_KEY'} autoCapitalize="none" autoCorrect={false} className="w-[42%]" accessibilityLabel={t('Name des Schlüssels')} testID="own-key-name" />
          <Input value={r.value} onChangeText={(value) => set(i, { value })} placeholder={t('Wert')} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" className="min-w-0 flex-1" accessibilityLabel={t('Wert von {name}', { name: r.name })} testID="own-key-value" />
          <Button size="icon-sm" variant="ghost" onPress={() => onChange(rows.filter((_, j) => j !== i))} accessibilityLabel={t('Entfernen')}><Icon as={X} size={14} tone="muted-foreground" /></Button>
        </View>
      ))}
      <Button size="sm" variant="ghost" className="self-start" onPress={() => onChange([...rows, { name: '', value: '' }])} testID="own-key-add"><Icon as={Plus} size={13} /><Text>{t('Schlüssel hinzufügen')}</Text></Button>
    </Field>
  )
}
