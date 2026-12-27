// Settings → Agents, profile lifecycle and SOUL (ADR 0042): the inline forms under a profile row (describe, rename,
// SOUL editor, delete confirmation) and the "new profile" and "backups" groups. Every write goes through the
// backend's hermes-admin (Hermes' own CLI, fixed argv; SOUL.md with a guard against outside changes) and answers
// with the change and its undo; the section shows that change with an undo button (AgentsSection).
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { AgentProfile, ModelOptions, ProfileBackup, ProfileContents, ProfileWrite } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { ModelPicker } from '@/components/ModelPicker'
import { agentProfileBackups, agentProfileContents, createAgentProfile, deleteAgentProfile, describeAgentProfile, loadAgentSoul, renameAgentProfile, restoreAgentProfile, saveAgentSoul } from '@/lib/store'
import { lineDiff } from '@/lib/line-diff'
import { hideMarks, restoreMarks } from '@/lib/soul-marks'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'

/** Hermes' profile id rule (hermes-profiles.mjs PROFILE_NAME). */
export const PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/
const NAME_HINT = () => t('Kleinbuchstaben, Ziffern, - und _')
const errText = (e: unknown) => String((e as Error)?.message || e)

type Done = (r: ProfileWrite) => void

function useWrite(onDone: Done) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (p: () => Promise<ProfileWrite>) => {
    setBusy(true); setError('')
    p().then(onDone).catch((e) => setError(errText(e))).finally(() => setBusy(false))
  }
  return { busy, error, run }
}

function Actions({ busy, onSave, onCancel, save, disabled, destructive, testID }: { busy: boolean; onSave: () => void; onCancel: () => void; save: string; disabled?: boolean; destructive?: boolean; testID: string }) {
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <Button size="sm" variant={destructive ? 'destructive' : 'default'} className="max-w-full" onPress={onSave} disabled={busy || disabled} testID={testID}>
        {busy ? <Spinner /> : null}<Text>{save}</Text>
      </Button>
      <Button size="sm" variant="ghost" onPress={onCancel} disabled={busy}><Text>{t('Abbrechen')}</Text></Button>
    </View>
  )
}

const ErrorText = ({ text, testID }: { text: string; testID?: string }) => (text ? <Text className="text-xs text-destructive" testID={testID}>{text}</Text> : null)
const Panel = ({ children, testID }: { children: React.ReactNode; testID: string }) => <View className="gap-2 px-4 pb-3" testID={testID}>{children}</View>

export function DescribeForm({ profile, onDone, onCancel }: { profile: AgentProfile; onDone: Done; onCancel: () => void }) {
  const [text, setText] = useState(profile.description || '')
  const { busy, error, run } = useWrite(onDone)
  const save = () => text.trim() && run(() => describeAgentProfile(profile.name, text.trim()))
  return (
    <Panel testID={`agent-describe-${profile.name}`}>
      <Input value={text} onChangeText={setText} onSubmitEditing={save} placeholder={t('Wofür ist dieses Profil da?')} maxLength={300} autoFocus className="min-h-9" accessibilityLabel={t('Beschreibung')} testID="agent-describe-input" />
      <Text className="text-xs text-muted-foreground">{t('Eine Zeile in profile.yaml; Agentbox zeigt sie in der Profilliste.')}</Text>
      <ErrorText text={error} />
      <Actions busy={busy} onSave={save} onCancel={onCancel} save={t('Speichern')} disabled={!text.trim() || text.trim() === profile.description} testID="agent-describe-save" />
    </Panel>
  )
}

export function RenameForm({ profile, onDone, onCancel }: { profile: AgentProfile; onDone: Done; onCancel: () => void }) {
  const [name, setName] = useState(profile.name)
  const { busy, error, run } = useWrite(onDone)
  const valid = PROFILE_NAME.test(name) && name !== profile.name && name !== 'default'
  const save = () => valid && run(() => renameAgentProfile(profile.name, name))
  return (
    <Panel testID={`agent-rename-${profile.name}`}>
      <Input value={name} onChangeText={(v) => setName(v.toLowerCase())} onSubmitEditing={save} autoCapitalize="none" autoCorrect={false} autoFocus maxLength={64} className={cn('min-h-9', D && 'max-w-80')} accessibilityLabel={t('Neuer Name')} testID="agent-rename-input" />
      <Text className="text-xs text-muted-foreground">{t('{hint}. Agentbox zieht Sitzungen, Gedächtnis und Gateway-Dienst mit um; Labels, die das Profil nennen, folgen.', { hint: NAME_HINT() })}</Text>
      <ErrorText text={error} />
      <Actions busy={busy} onSave={save} onCancel={onCancel} save={t('Umbenennen')} disabled={!valid} testID="agent-rename-save" />
    </Panel>
  )
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function DeleteConfirm({ profile, onDone, onCancel }: { profile: AgentProfile; onDone: Done; onCancel: () => void }) {
  const [what, setWhat] = useState<ProfileContents | null>(null)
  const [loadError, setLoadError] = useState('')
  const { busy, error, run } = useWrite(onDone)
  useEffect(() => { agentProfileContents(profile.name).then(setWhat).catch((e) => setLoadError(errText(e))) }, [profile.name])
  const parts = what ? [
    count(what.sessions, t('Sitzung'), t('Sitzungen')),
    count(what.memory, t('Gedächtnisdatei'), t('Gedächtnisdateien')),
    count(what.skills, t('Skill'), t('Skills')),
    count(what.crons, t('Cron-Job'), t('Cron-Jobs')),
  ] : []
  return (
    <View className="mx-4 mb-3 gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3" testID={`agent-delete-${profile.name}`}>
      <Text className="font-medium text-destructive">{t('{name} löschen?', { name: profile.name })}</Text>
      {!what && !loadError ? <Spinner /> : null}
      {!!what && <Text className="text-sm" testID="agent-delete-contents">{t('Mit dem Profil gehen: {list}, dazu SOUL, Einstellungen und Logs.', { list: parts.join(', ') })}</Text>}
      {!!what?.labels.length && <Text className="text-sm">{t('Diese Labels verlieren ihren Bot: {labels}.', { labels: what.labels.join(', ') })}</Text>}
      <Text className="text-xs text-muted-foreground">{t('Vorher wird ein Backup exportiert. Zugangsdaten (.env, Logins) sind darin nicht enthalten. Rückgängig importiert das Backup wieder.')}</Text>
      <ErrorText text={loadError || error} />
      <Actions busy={busy} onSave={() => run(() => deleteAgentProfile(profile.name))} onCancel={onCancel} save={t('Backup exportieren und löschen')} destructive disabled={!what} testID="agent-delete-confirm" />
    </View>
  )
}

/** The SOUL editor: load, edit, save (refused when the file changed since it was loaded). Ace's is read-only here. */
export function SoulEditor({ profile, locked, onDone, onCancel }: { profile: AgentProfile; locked: boolean; onDone: Done; onCancel: () => void }) {
  const [base, setBase] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [loadError, setLoadError] = useState('')
  const { busy, error, run } = useWrite(onDone)
  useEffect(() => {
    loadAgentSoul(profile.name).then((s) => { setBase(s.text); setText(hideMarks(s.text)) }).catch((e) => setLoadError(errText(e)))
  }, [profile.name])
  const changed = base != null && text !== hideMarks(base)
  return (
    <Panel testID={`agent-soul-${profile.name}`}>
      {base == null && !loadError ? <Spinner /> : null}
      {base != null && (
        <Input value={text} onChangeText={setText} multiline editable={!locked} textAlignVertical="top" autoCapitalize="none" autoCorrect={false} spellCheck={false}
          className={cn('py-2 font-mono text-xs', D ? 'min-h-72' : 'min-h-64')} accessibilityLabel={t('SOUL von {name}', { name: profile.name })} testID="agent-soul-input" />
      )}
      <Text className="text-xs text-muted-foreground">
        {locked ? t('Nur lesen: die eingebauten Regeln des System-Bots bleiben fest, seine eigenen Angaben stehen unter Einstellungen → Ace.') : t('SOUL.md des Profils: wer es ist und wie es arbeitet. Gilt ab der nächsten Sitzung.')}
      </Text>
      <ErrorText text={loadError || error} testID="agent-soul-error" />
      {locked
        ? <Button size="sm" variant="ghost" onPress={onCancel} className="self-start"><Text>{t('Schließen')}</Text></Button>
        : <Actions busy={busy} onSave={() => run(() => saveAgentSoul(profile.name, restoreMarks(base!, text), base))} onCancel={onCancel} save={t('Speichern')} disabled={!changed} testID="agent-soul-save" />}
    </Panel>
  )
}

/** What the last SOUL save changed, line by line. */
export function SoulDiff({ before, after }: { before: string; after: string }) {
  const lines = lineDiff(before, after)
  return (
    <View className="gap-px rounded-lg border border-border bg-background p-2" testID="agent-soul-diff">
      {lines.map((l, i) => l.op === '…'
        ? <Text key={i} className="font-mono text-xs text-muted-foreground">{t('… {n} unveränderte Zeilen', { n: l.skipped })}</Text>
        : <Text key={i} className={cn('font-mono text-xs', l.op === '+' ? 'bg-success/10 text-success-foreground' : l.op === '-' ? 'bg-destructive/10 text-destructive' : 'text-muted-foreground')} numberOfLines={3}>{`${l.op} ${l.text}`}</Text>)}
    </View>
  )
}

/** "Neues Profil": name, a line about it and its default model (the served profile's list, or a custom id). */
export function NewProfile({ options, taken, onDone }: { options: ModelOptions | null; taken: string[]; onDone: Done }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [model, setModel] = useState('')
  const [custom, setCustom] = useState(false)
  const [customModel, setCustomModel] = useState('')
  const [customProvider, setCustomProvider] = useState('')
  const { busy, error, run } = useWrite((r) => { setOpen(false); setName(''); setDescription(''); setModel(''); setCustom(false); onDone(r) })
  const exists = taken.includes(name)
  const valid = PROFILE_NAME.test(name) && !exists && name !== 'default'
  let choice: { model: string | null; provider: string | null } = { model: null, provider: null }
  if (custom) choice = { model: customModel.trim() || null, provider: customProvider.trim() || null }
  else if (model) { try { const [provider, m] = JSON.parse(model) as string[]; choice = { model: m, provider: provider || null } } catch { /* default */ } }
  const create = () => valid && run(() => createAgentProfile({ name, description: description.trim() || undefined, model: choice.model, provider: choice.provider }))
  if (!open) {
    return (
      <SettingsGroup title={t('Neues Profil')} testID="agents-new">
        <SettingRow label={t('Profil anlegen')} description={t('Ein frisches Profil mit eigener SOUL, eigenen Skills und eigenem Gedächtnis; die Logins teilt es mit den anderen.')}>
          <Button size="sm" variant="outline" onPress={() => setOpen(true)} testID="agents-new-open"><Text>{t('Anlegen …')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
    )
  }
  return (
    <SettingsGroup title={t('Neues Profil')} testID="agents-new">
      <View className="gap-3 p-4" testID="agents-new-form">
        <View className="gap-1">
          <Text className="text-xs font-medium">{t('Name')}</Text>
          <Input value={name} onChangeText={(v) => setName(v.toLowerCase())} autoCapitalize="none" autoCorrect={false} autoFocus maxLength={64} placeholder="writer" className={cn('min-h-9', D && 'max-w-80')} accessibilityLabel={t('Name')} testID="agents-new-name" />
          <Text className={cn('text-xs', exists ? 'text-destructive' : 'text-muted-foreground')}>{exists ? t('Ein Profil mit diesem Namen gibt es schon.') : NAME_HINT()}</Text>
        </View>
        <View className="gap-1">
          <Text className="text-xs font-medium">{t('Beschreibung')}</Text>
          <Input value={description} onChangeText={setDescription} maxLength={300} placeholder={t('Wofür ist dieses Profil da?')} className="min-h-9" accessibilityLabel={t('Beschreibung')} testID="agents-new-description" />
        </View>
        <View className="gap-1">
          <Text className="text-xs font-medium">{t('Standardmodell')}</Text>
          {options && !custom ? (
            <ModelPicker wide={D} options={options} value={model} onChange={(v) => (v === 'custom' ? setCustom(true) : setModel(v))} withDefault extra={[{ value: 'custom', text: t('Eigene Modell-ID …') }]} fallbackLabel={t('Agentbox-Standard')} testID="agents-new-model" label={t('Standardmodell')} />
          ) : (
            <View className={cn('gap-2', D && 'flex-row')}>
              <Input value={customModel} onChangeText={setCustomModel} autoCapitalize="none" autoCorrect={false} placeholder={t('Modell-ID, z. B. claude-opus-5-6')} className={cn('min-h-9', D && 'flex-1')} accessibilityLabel={t('Modell-ID')} testID="agents-new-custom-model" />
              <Input value={customProvider} onChangeText={setCustomProvider} autoCapitalize="none" autoCorrect={false} placeholder={t('Provider, z. B. anthropic')} className={cn('min-h-9', D && 'w-44')} accessibilityLabel={t('Provider')} />
            </View>
          )}
        </View>
        <ErrorText text={error} testID="agents-new-error" />
        <Actions busy={busy} onSave={create} onCancel={() => setOpen(false)} save={t('Anlegen')} disabled={!valid} testID="agents-new-create" />
      </View>
    </SettingsGroup>
  )
}

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
/** "20261222-101500" in a backup file name → a readable time. */
const when = (file: string) => {
  const m = file.match(/-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}\.tar\.gz$/)
  return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]} UTC` : file
}

/** The export archives deletes kept: restore one under its name while that name is free. */
export function Backups({ taken, version, onDone }: { taken: string[]; version: number; onDone: Done }) {
  const [list, setList] = useState<ProfileBackup[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { agentProfileBackups().then((r) => setList(r.backups)).catch(() => setList([])) }, [version])
  if (!list?.length) return null
  const restore = (b: ProfileBackup) => {
    setBusy(b.file); setError('')
    restoreAgentProfile(b.profile, b.file).then(onDone).catch((e) => setError(errText(e))).finally(() => setBusy(null))
  }
  return (
    <SettingsGroup title={t('Backups gelöschter Profile')} description={t('Exporte, die vor dem Löschen angelegt wurden (ohne Zugangsdaten), im Datenordner des Backends.')} testID="agents-backups">
      {list.slice(0, 10).map((b) => (
        <SettingRow key={b.file} label={b.profile} description={`${when(b.file)} · ${size(b.size)}`} testID={`agents-backup-${b.file}`}>
          <Button size="sm" variant="outline" disabled={!!busy || taken.includes(b.profile)} onPress={() => restore(b)} testID={`agents-restore-${b.profile}`}>
            {busy === b.file ? <Spinner /> : null}<Text>{taken.includes(b.profile) ? t('Name belegt') : t('Wiederherstellen')}</Text>
          </Button>
        </SettingRow>
      ))}
      {!!error && <Text className="px-4 pb-3 text-xs text-destructive">{error}</Text>}
    </SettingsGroup>
  )
}
