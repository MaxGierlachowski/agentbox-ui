// The setup of the owner's own program (ADR 0030): what signs it in, what checks it, its settings and its secrets, and
// whether the box signs it in again by itself. Secrets are only ever written: the box answers with their names alone.
import { useState } from 'react'
import { View } from 'react-native'
import { KeyRound, Plus, X } from 'lucide-react-native'
import { Field } from '@/components/library/parts'
import { Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { boxPost, errorText } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { canRenew, configureInput, draftOf, isEnvName, secretsAfter, setupProblem, type SetupDraft } from '@/lib/program-setup'
import { setupProblemText, type Program, type ProgramSetup as Setup } from '@/lib/programs'
import { toast } from '@/lib/store'

export function ProgramSetup({ id, name, setup, onSaved }: { id: string; name: string; setup: Setup; onSaved: (program: Program) => Promise<void> }) {
  const [draft, setDraft] = useState<SetupDraft>(() => draftOf(setup))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const change = (patch: Partial<SetupDraft>) => { setDraft((d) => ({ ...d, ...patch })); setProblem(undefined) }
  const input = configureInput(id, setup, draft)
  const wrong = setupProblem(draft)
  const renewable = canRenew(setup, draft)
  const save = async () => {
    if (!input) return
    if (wrong) { setProblem(setupProblemText(wrong)); return }
    setBusy(true)
    try {
      const program = await boxPost<Program>('programs/configure', input)
      // What was typed as secret is gone from the app once the box has it.
      setDraft(program.setup ? draftOf(program.setup) : { ...draft, secrets: {} })
      toast(t('Gespeichert'), 'success')
      await onSaved(program)
    } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  return (
    <View className="gap-4 border-t border-border pt-4" testID="program-setup">
      <View className="gap-0.5">
        <Text className="font-semibold">{t('Einrichtung')}</Text>
        <Text className="text-sm text-muted-foreground">{t('So meldet die Agentbox {name} an und prüft, ob es noch angemeldet ist.', { name })}</Text>
      </View>
      <Field label={t('Befehl zum Anmelden oder Einrichten')} hint={t('Was nach dem Namen des Programms kommt, zum Beispiel „login“, „auth login“ oder „init“. Er steht in der Anleitung.')}>
        <Input value={draft.command} onChangeText={(command) => change({ command })} maxLength={200} autoCapitalize="none" autoCorrect={false} testID="setup-command" />
      </Field>
      <Field label={t('Befehl zum Prüfen')} hint={t('Klappt nur, solange {name} angemeldet ist, zum Beispiel „whoami“. Leer lassen, wenn es keinen gibt.', { name })}>
        <Input value={draft.check} onChangeText={(check) => change({ check })} maxLength={200} autoCapitalize="none" autoCorrect={false} placeholder={t('Keiner')} testID="setup-check" />
      </Field>
      {setup.signOut !== undefined && (
        <Field label={t('Befehl zum Abmelden')} hint={t('Beendet eine alte Anmeldung, bevor sich {name} von selbst wieder anmeldet, zum Beispiel „logout --force“. Leer lassen, wenn es keinen braucht.', { name })}>
          <Input value={draft.signOut} onChangeText={(signOut) => change({ signOut })} maxLength={200} autoCapitalize="none" autoCorrect={false} placeholder={t('Keiner')} testID="setup-sign-out" />
        </Field>
      )}
      <Settings rows={draft.env} onChange={(env) => change({ env })} />
      <Secrets setup={setup} secrets={draft.secrets} onChange={(secrets) => change({ secrets })} />
      <View className="flex-row items-start gap-3">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-sm font-medium">{t('Von selbst wieder anmelden')}</Text>
          <Text className="text-xs text-muted-foreground">
            {renewable
              ? t('Schlägt die Prüfung fehl, meldet die Agentbox {name} einmal von selbst mit den Geheimnissen wieder an. Gut für Zugänge, die nach kurzer Zeit ablaufen.', { name })
              : t('Geht erst mit einem Befehl zum Prüfen und einem Geheimnis.')}
          </Text>
        </View>
        <Switch value={draft.renew && renewable} disabled={!renewable} onValueChange={(renew) => change({ renew })} accessibilityLabel={t('Von selbst wieder anmelden')} testID="setup-renew" />
      </View>
      {!!problem && <Problem text={problem} />}
      <Button className="self-start" disabled={!input || busy} onPress={save} testID="setup-save"><Text>{busy ? t('Wird gespeichert …') : t('Speichern')}</Text></Button>
    </View>
  )
}

/** Settings that are not secret: Ace and the agents start the program with them. */
function Settings({ rows, onChange }: { rows: SetupDraft['env']; onChange: (rows: SetupDraft['env']) => void }) {
  const set = (i: number, patch: Partial<SetupDraft['env'][number]>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <Field label={t('Einstellungen')} hint={t('Nicht geheim: Ace und deine Agents sehen sie. Ein Schlüssel gehört zu den Geheimnissen.')}>
      {rows.map((row, i) => (
        <View key={i} className="gap-1.5 rounded-lg border border-border p-2.5" testID={`setup-env-${i}`}>
          <View className="flex-row items-center gap-2">
            <Input className="min-w-0 flex-1 font-mono" value={row.name} onChangeText={(name) => set(i, { name: name.toUpperCase() })} maxLength={64} autoCapitalize="characters" autoCorrect={false} placeholder={t('NAME')} accessibilityLabel={t('Name der Einstellung')} testID="setup-env-name" />
            <Button size="icon" variant="ghost" accessibilityLabel={t('{name} entfernen', { name: row.name || t('Einstellung') })} onPress={() => onChange(rows.filter((_, j) => j !== i))} testID="setup-env-remove"><Icon as={X} size={15} /></Button>
          </View>
          <Input className="font-mono" value={row.value} onChangeText={(value) => set(i, { value })} maxLength={500} autoCapitalize="none" autoCorrect={false} placeholder={t('Wert')} accessibilityLabel={t('Wert von {name}', { name: row.name || t('NAME') })} testID="setup-env-value" />
        </View>
      ))}
      <Button size="sm" variant="ghost" className="self-start" onPress={() => onChange([...rows, { name: '', value: '' }])} testID="setup-env-add"><Icon as={Plus} size={14} /><Text>{t('Einstellung hinzufügen')}</Text></Button>
    </Field>
  )
}

/** The names of the saved secrets, each replaced or removed; values are typed masked and never shown again. */
function Secrets({ setup, secrets, onChange }: { setup: Setup; secrets: SetupDraft['secrets']; onChange: (secrets: SetupDraft['secrets']) => void }) {
  const [replacing, setReplacing] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newValue, setNewValue] = useState('')
  const names = [...new Set([...setup.secrets, ...Object.keys(secrets)])]
  const set = (name: string, value: string | null) => onChange({ ...secrets, [name]: value })
  const undo = (name: string) => { const { [name]: _, ...rest } = secrets; onChange(rest); setReplacing((r) => r.filter((n) => n !== name)) }
  const newOk = isEnvName(newName.trim()) && !!newValue && !names.includes(newName.trim())
  const add = () => { if (!newOk) return; set(newName.trim(), newValue); setNewName(''); setNewValue(''); setAdding(false) }
  return (
    <Field label={t('Geheimnisse')} hint={t('Zum Beispiel ein Zugangsschlüssel. Nach dem Speichern zeigt sie niemand mehr an, auch nicht dir. Nur die Anmeldung und die Prüfung bekommen sie. Ace und deine Agents bekommen sie nicht gereicht, laufen aber als derselbe Linux Benutzer und könnten sie deshalb lesen.')}>
      {names.map((name) => {
        const saved = setup.secrets.includes(name)
        const removed = secrets[name] === null
        const typing = replacing.includes(name) || (!saved && !removed)
        return (
          <View key={name} className="gap-1.5 rounded-lg border border-border p-2.5" testID={`setup-secret-${name}`}>
            <View className="flex-row items-center gap-2">
              <Icon as={KeyRound} size={14} tone="muted-foreground" />
              <Text className={removed ? 'min-w-0 flex-1 font-mono text-sm text-muted-foreground line-through' : 'min-w-0 flex-1 font-mono text-sm'}>{name}</Text>
              {saved && !removed && !typing && <Text className="text-xs text-muted-foreground">••••••••</Text>}
            </View>
            <View className="flex-row flex-wrap items-center justify-end gap-1">
              {(removed || (saved && typing)) && <Button size="sm" variant="ghost" onPress={() => undo(name)} testID="setup-secret-undo"><Text className="text-muted-foreground">{t('Rückgängig')}</Text></Button>}
              {saved && !removed && !typing && <Button size="sm" variant="outline" onPress={() => setReplacing((r) => [...r, name])} testID="setup-secret-replace"><Text>{t('Ersetzen')}</Text></Button>}
              {!removed && !(saved && typing) && <Button size="sm" variant="ghost" onPress={() => (saved ? set(name, null) : undo(name))} testID="setup-secret-remove"><Text className="text-destructive">{t('Entfernen')}</Text></Button>}
            </View>
            {typing && !removed && (
              <Input value={secrets[name] ?? ''} onChangeText={(value) => (value || saved ? set(name, value) : undo(name))} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder={t('Neuer Wert')} accessibilityLabel={t('Neuer Wert für {name}', { name })} testID="setup-secret-value" />
            )}
          </View>
        )
      })}
      {adding ? (
        <View className="gap-2 rounded-lg border border-border p-2.5" testID="setup-secret-new">
          <Input className="font-mono" value={newName} onChangeText={(v) => setNewName(v.toUpperCase())} maxLength={64} autoCapitalize="characters" autoCorrect={false} placeholder={t('NAME, zum Beispiel PROTON_PASS_PERSONAL_ACCESS_TOKEN')} accessibilityLabel={t('Name des Geheimnisses')} testID="setup-secret-name" />
          <Input value={newValue} onChangeText={setNewValue} onSubmitEditing={add} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" maxLength={4000} placeholder={t('Wert')} accessibilityLabel={t('Wert des Geheimnisses')} testID="setup-secret-new-value" />
          <View className="flex-row gap-2">
            <Button size="sm" disabled={!newOk} onPress={add} testID="setup-secret-add-ok"><Text>{t('Übernehmen')}</Text></Button>
            <Button size="sm" variant="ghost" onPress={() => { setAdding(false); setNewName(''); setNewValue('') }}><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>
          </View>
        </View>
      ) : <Button size="sm" variant="ghost" className="self-start" onPress={() => setAdding(true)} testID="setup-secret-add"><Icon as={Plus} size={14} /><Text>{t('Geheimnis hinzufügen')}</Text></Button>}
      {secretsAfter(setup, secrets).length !== setup.secrets.length || Object.values(secrets).some((v) => v !== null)
        ? <Text className="text-xs text-muted-foreground">{t('Wird erst mit „Speichern“ übernommen.')}</Text> : null}
    </Field>
  )
}
