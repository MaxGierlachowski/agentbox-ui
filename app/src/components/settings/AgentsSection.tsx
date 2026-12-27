// Settings → Agents (ADR 0040): the Hermes profiles of this backend's Hermes home, one compact row each (name,
// kind, a line about it, last session) with its default model on the right. The model list of a row is Hermes'
// model.options of THAT profile (the same list the new-chat picker shows, so models Hermes' static catalog
// does not know yet are there), plus "Eigene Modell-ID …" for an id the list does not show. A change is written
// by Hermes' CLI into that profile, read back and shown with an undo. Ace's row is the same value as the model
// in Settings → Ace (one source: Ace's profile).
// Profile lifecycle and SOUL (ADR 0042): a row's "…" menu describes, renames, deletes (after an export backup) or
// opens the SOUL editor; "Neues Profil" creates one; a delete's backup can be restored. The served profile and
// Ace's are not renamed or deleted, Ace's SOUL is read-only here. The last change shows with its undo.
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, View } from 'react-native'
import { Ellipsis, History } from 'lucide-react-native'
import type { AgentModelChange, AgentProfile, AgentProfilesView, ModelOptions, ProfileWrite } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { ModelPicker, useLiveModels } from '@/components/ModelPicker'
import { agentModelOptions, loadAgentProfiles, setAgentModel, undoProfileChange, useStore } from '@/lib/store'
import { openMenu } from '@/lib/menu'
import { showSettings } from '@/lib/nav'
import { encodeChoice, modelName, withLiveModels } from '@/lib/models'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { Placeholder } from './Settled'
import { botName } from './SystemBotSection'
import { AgentIdeas } from './AgentIdeas'
import { Backups, DeleteConfirm, DescribeForm, NewProfile, RenameForm, SoulDiff, SoulEditor } from './AgentProfileForms'

const CUSTOM = 'custom'
const KIND: Record<AgentProfile['kind'], { label: () => string; variant: BadgeVariant }> = {
  main: { label: () => t('Hauptprofil'), variant: 'info' },
  ace: { label: () => botName(), variant: 'success' },
  bot: { label: () => t('Bot'), variant: 'muted' },
  unused: { label: () => t('ungenutzt'), variant: 'outline' },
}

type Model = AgentProfile['model']
const modelText = (m: { model: string | null } | null) => (m?.model ? modelName(m.model) : t('keins'))
/** A picker value → the pair to write (null for the extra entries). */
function decode(value: string): { model: string; provider: string | null } | null {
  try {
    const [provider, model] = JSON.parse(value) as unknown[]
    return typeof model === 'string' && model ? { model, provider: typeof provider === 'string' && provider ? provider : null } : null
  } catch { return null }
}

/** The models of one profile: loading, its list, or none (gateway offline, profile not served: custom id only). */
type Options = { state: 'loading' } | { state: 'ok'; options: ModelOptions } | { state: 'none'; error: string }

function CustomModel({ profile, onSave, onCancel }: { profile: AgentProfile; onSave: (model: string, provider: string | null) => void; onCancel: () => void }) {
  const [model, setModel] = useState('')
  const [provider, setProvider] = useState(profile.model?.provider || '')
  const save = () => { if (model.trim()) onSave(model.trim(), provider.trim() || null) }
  return (
    <View className={cn('gap-2 px-4 pb-3', D ? 'flex-row items-center' : '')} testID={`agent-custom-${profile.name}`}>
      <Input value={model} onChangeText={setModel} onSubmitEditing={save} placeholder={t('Modell-ID, z. B. claude-opus-5-6')} autoCapitalize="none" autoCorrect={false} autoFocus className={cn('min-h-9', D && 'flex-1')} accessibilityLabel={t('Modell-ID')} testID="agent-custom-model" />
      <Input value={provider} onChangeText={setProvider} onSubmitEditing={save} placeholder={t('Provider, z. B. anthropic')} autoCapitalize="none" autoCorrect={false} className={cn('min-h-9', D && 'w-44')} accessibilityLabel={t('Provider')} testID="agent-custom-provider" />
      <View className="flex-row gap-2">
        <Button size="sm" onPress={save} disabled={!model.trim()} testID="agent-custom-save"><Text>{t('Setzen')}</Text></Button>
        <Button size="sm" variant="ghost" onPress={onCancel}><Text>{t('Abbrechen')}</Text></Button>
      </View>
    </View>
  )
}

type Panel = 'describe' | 'rename' | 'soul' | 'delete' | null
type RowAction = Exclude<Panel, null> | 'ace'

/** What the "…" menu of a row offers: the served profile and Ace's keep their name and stay; Ace's SOUL is his. */
function rowActions(profile: AgentProfile): { id: RowAction; text: string; destructive?: boolean }[] {
  const fixed = profile.kind === 'main' || profile.kind === 'ace' || profile.name === 'default'
  return [
    profile.kind === 'ace' ? { id: 'ace' as const, text: t('Einstellungen von {name}', { name: botName() }) } : { id: 'describe' as const, text: t('Beschreibung ändern') },
    { id: 'soul', text: profile.kind === 'ace' ? t('SOUL ansehen') : t('SOUL bearbeiten') },
    ...(fixed ? [] : [{ id: 'rename' as const, text: t('Umbenennen') }, { id: 'delete' as const, text: t('Löschen …'), destructive: true }]),
  ]
}

function RowMenu({ profile, onAction }: { profile: AgentProfile; onAction: (a: RowAction) => void }) {
  const more = useRef<ComponentRef<typeof View>>(null)
  const [sheet, setSheet] = useState(false)
  const items = rowActions(profile)
  const open = () => {
    if (!D) { setSheet(true); return }
    more.current?.measureInWindow((x, y, w, h) => {
      const plain = items.filter((i) => !i.destructive)
      const danger = items.filter((i) => i.destructive)
      openMenu([...plain, ...(danger.length ? ['-' as const, ...danger] : [])], { x: x + w, y: y + h + 4, align: 'right' }, (id) => onAction(id as RowAction))
    })
  }
  return (
    <View ref={more} collapsable={false}>
      <Button variant="ghost" size="icon-sm" onPress={open} accessibilityLabel={t('Mehr zu {name}', { name: profile.name })} testID={`agent-more-${profile.name}`}><Icon as={Ellipsis} size={16} /></Button>
      {!D && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)}>
          <Text className="px-1 pb-2 text-sm font-semibold">{profile.name}</Text>
          {items.map((a) => (
            <Pressable key={a.id} onPress={() => { setSheet(false); onAction(a.id) }} className="min-h-12 justify-center rounded-lg px-1 active:bg-accent" accessibilityRole="button" testID={`agent-action-${a.id}`}>
              <Text className={cn('text-touch', a.destructive && 'text-destructive')}>{a.text}</Text>
            </Pressable>
          ))}
        </BottomSheet>
      )}
    </View>
  )
}

/** What a person calls a profile. On a box the main one is Ace himself and his own one is his work in the background. */
function wording(profile: AgentProfile, onBox: boolean) {
  const name = botName()
  if (onBox && profile.kind === 'main') return { name, description: t('Dein Assistent in allen Chats') }
  if (onBox && profile.kind === 'ace') return { name: t('{name} im Hintergrund', { name }), description: t('Achtet auf Board, Agents und Inbox und meldet sich, wenn du etwas wissen oder entscheiden solltest') }
  return { name: profile.title || profile.name, description: profile.description }
}

function AgentRow({ profile, options, onChanged, onWrite }: { profile: AgentProfile; options: Options | undefined; onChanged: (v: AgentModelChange) => void; onWrite: (r: ProfileWrite) => void }) {
  const [panel, setPanel] = useState<Panel>(null)
  const [custom, setCustom] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [change, setChange] = useState<AgentModelChange | null>(null)
  const kind = KIND[profile.kind]
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const said = wording(profile, onBox)

  const write = (choice: { model: string | null; provider?: string | null }, undo = false) => {
    setBusy(true); setError('')
    setAgentModel(profile.name, choice)
      .then((r) => { onChanged(r); setChange(undo ? null : r); setCustom(false) })
      .catch((e) => setError(String(e?.message || e)))
      .finally(() => setBusy(false))
  }
  const pick = (value: string) => {
    if (value === CUSTOM) { setCustom(true); return }
    const c = decode(value)
    if (c && (c.model !== profile.model?.model || c.provider !== profile.model?.provider)) write(c)
  }
  const undo = () => change && write(change.before.model ? change.before : { model: null }, true)

  const meta = [
    profile.lastActive ? t('zuletzt aktiv {when}', { when: relTime(profile.lastActive) }) : profile.kind === 'main' ? '' : t('noch keine Sitzung'),
  ].filter(Boolean).join(' · ')
  const action = (a: RowAction) => (a === 'ace' ? showSettings('bot') : setPanel((p) => (p === a ? null : a)))
  const written = (r: ProfileWrite) => { setPanel(null); onWrite(r) }
  const label = (
    <View className="flex-row items-center gap-2">
      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
        <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{said.name}</Text>
        {!(onBox && profile.kind === 'ace') && <Badge variant={kind.variant} size="sm"><Text>{kind.label()}</Text></Badge>}
      </View>
      {!D && <RowMenu profile={profile} onAction={action} />}
    </View>
  )
  const description = (
    <View className="gap-0.5">
      {!!said.description && <Text className="text-xs text-muted-foreground" numberOfLines={2}>{said.description}</Text>}
      {!!meta && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{meta}</Text>}
      {profile.kind === 'ace' && <Text className="text-xs text-muted-foreground">{t('Dasselbe Modell wie unter {name}', { name: botName() })}</Text>}
    </View>
  )
  const current: Model = profile.model
  const value = current ? encodeChoice({ provider: current.provider || '', model: current.model }) : ''
  const fallback = current ? modelName(current.model) : t('kein Modell gesetzt')
  const a11y = t('Modell von {name}', { name: said.name })

  return (
    <View testID={`agent-row-${profile.name}`}>
      <SettingRow label={label} description={description} stack>
        <View className="flex-row items-center gap-1">
        {busy || options?.state === 'loading' || !options ? (
          <View className={cn('flex-row items-center gap-2', D ? 'h-8' : 'h-10')}><Spinner /><Text className="text-xs text-muted-foreground" numberOfLines={1}>{modelName(current?.model || '')}</Text></View>
        ) : options.state === 'ok' ? (
          <ModelPicker wide={D} options={options.options} value={value} onChange={pick} withDefault={false} extra={[{ value: CUSTOM, text: t('Eigene Modell-ID …') }]} fallbackLabel={fallback} testID={`agent-model-${profile.name}`} label={a11y} />
        ) : (
          <Button variant="outline" size="sm" onPress={() => setCustom(true)} accessibilityLabel={a11y} className={cn('justify-between', D ? 'max-w-60' : 'w-full')} testID={`agent-model-${profile.name}`}>
            <Text className="shrink" numberOfLines={1}>{fallback}</Text>
          </Button>
        )}
        {D && <RowMenu profile={profile} onAction={action} />}
        </View>
      </SettingRow>
      {options?.state === 'none' && !custom && <Text className="px-4 pb-2 text-xs text-muted-foreground">{t('Keine Modellliste für dieses Profil; eine Modell-ID geht trotzdem.')}</Text>}
      {custom && <CustomModel profile={profile} onSave={(model, provider) => write({ model, provider })} onCancel={() => setCustom(false)} />}
      {!!change && (
        <View className="flex-row items-center gap-3 px-4 pb-3" testID={`agent-change-${profile.name}`}>
          <Text className="min-w-0 flex-1 text-xs text-muted-foreground" numberOfLines={2}>{t('Gesetzt: {now} · vorher {was}', { now: modelText(change.after), was: modelText(change.before) })}</Text>
          <Button size="sm" variant="ghost" onPress={undo} testID={`agent-undo-${profile.name}`}><Text>{t('Rückgängig')}</Text></Button>
        </View>
      )}
      {!!error && <Text className="px-4 pb-3 text-xs text-destructive" testID={`agent-error-${profile.name}`}>{error}</Text>}
      {panel === 'describe' && <DescribeForm profile={profile} onDone={written} onCancel={() => setPanel(null)} />}
      {panel === 'rename' && <RenameForm profile={profile} onDone={written} onCancel={() => setPanel(null)} />}
      {panel === 'soul' && <SoulEditor profile={profile} locked={profile.kind === 'ace'} onDone={written} onCancel={() => setPanel(null)} />}
      {panel === 'delete' && <DeleteConfirm profile={profile} onDone={written} onCancel={() => setPanel(null)} />}
    </View>
  )
}

export function AgentsSection() {
  const [view, setView] = useState<AgentProfilesView | null>(null)
  const [error, setError] = useState('')
  const [options, setOptions] = useState<Record<string, Options>>({})
  const [last, setLast] = useState<ProfileWrite['change'] | null>(null)
  const [showDiff, setShowDiff] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [undoError, setUndoError] = useState('')
  const [version, setVersion] = useState(0)
  const live = useLiveModels()
  const withLive = (o: Options | undefined): Options | undefined => (o?.state === 'ok' ? { state: 'ok', options: withLiveModels(o.options, live) } : o)
  useEffect(() => {
    let active = true
    loadAgentProfiles().then((v) => {
      if (!active) return
      setView(v)
      setOptions(Object.fromEntries(v.profiles.map((p) => [p.name, { state: 'loading' } as Options])))
      // Each profile's own list, in parallel (the backend caches them like the new-chat picker's).
      for (const p of v.profiles) {
        agentModelOptions(p.name)
          .then((o): Options => (o?.providers?.length ? { state: 'ok', options: o } : { state: 'none', error: t('keine Provider') }))
          .catch((e): Options => ({ state: 'none', error: String(e?.message || e) }))
          .then((o) => { if (active) setOptions((all) => ({ ...all, [p.name]: o })) })
      }
    }).catch((e) => { if (active) setError(String(e?.message || e)) })
    return () => { active = false }
  }, [])
  if (error) return <Text className="text-sm text-muted-foreground">{t('Profile nicht geladen: {error}', { error })}</Text>
  if (!view) return <Placeholder heights={[320, 80, 120]} />
  const onChanged = (r: AgentModelChange) => setView({ served: r.served, ace: r.ace, profiles: r.profiles })
  const show = (v: AgentProfilesView) => {
    setView({ served: v.served, ace: v.ace, profiles: v.profiles })
    // A new or renamed profile: its own model list.
    for (const p of v.profiles) {
      if (options[p.name]) continue
      setOptions((all) => ({ ...all, [p.name]: { state: 'loading' } }))
      agentModelOptions(p.name)
        .then((o): Options => (o?.providers?.length ? { state: 'ok', options: o } : { state: 'none', error: t('keine Provider') }))
        .catch((e): Options => ({ state: 'none', error: String(e?.message || e) }))
        .then((o) => setOptions((all) => ({ ...all, [p.name]: o })))
    }
  }
  const onWrite = (r: ProfileWrite, undone = false) => {
    show(r)
    setLast(undone ? null : r.change)
    setShowDiff(false)
    setVersion((v) => v + 1)
  }
  const undo = () => {
    if (!last?.undo) return
    setUndoing(true); setUndoError('')
    undoProfileChange(last.undo).then((r) => onWrite(r, true)).catch((e) => setUndoError(String(e?.message || e))).finally(() => setUndoing(false))
  }
  const served = withLive(options[view.served])
  const taken = view.profiles.map((p) => p.name)
  return (
    <View className="gap-6">
      {!!last && (
        <Notice tone={last.kind === 'profile.delete' ? 'warning' : 'success'} icon={History} title={changeText(last)} testID="agents-change"
          right={last.undo ? <Button size="sm" variant="ghost" onPress={undo} disabled={undoing} testID="agents-undo">{undoing ? <Spinner /> : null}<Text>{t('Rückgängig')}</Text></Button> : undefined}>
          {last.kind === 'soul.set' && (
            <Button size="sm" variant="ghost" className="self-start" onPress={() => setShowDiff((v) => !v)} testID="agents-diff-toggle"><Text>{showDiff ? t('Änderungen ausblenden') : t('Änderungen anzeigen')}</Text></Button>
          )}
          {last.kind === 'soul.set' && showDiff && <SoulDiff before={String(last.before?.text ?? '')} after={String(last.after?.text ?? '')} />}
          {!!last.modelError && <Text className="text-xs text-destructive">{t('Modell nicht gesetzt: {error}', { error: last.modelError })}</Text>}
          {!!undoError && <Text className="text-xs text-destructive">{undoError}</Text>}
        </Notice>
      )}
      <SettingsGroup title={t('Profile')} description={t('Jedes Profil hat sein eigenes Standardmodell. Die Liste ist die, die Agentbox für dieses Profil anbietet.')} testID="agents-list">
        {view.profiles.map((p) => <AgentRow key={p.name} profile={p} options={withLive(options[p.name])} onChanged={onChanged} onWrite={onWrite} />)}
      </SettingsGroup>
      <NewProfile options={served?.state === 'ok' ? served.options : null} taken={taken} onDone={onWrite} />
      <AgentIdeas onCreated={() => loadAgentProfiles().then(show, (e) => setError(String(e?.message || e)))} />
      <Backups taken={taken} version={version} onDone={onWrite} />
    </View>
  )
}

/** One line about a profile write for the change notice. */
function changeText(c: ProfileWrite['change']): string {
  const a = (c.after || {}) as Record<string, unknown>
  const b = (c.before || {}) as Record<string, unknown>
  switch (c.kind) {
    case 'profile.create': return t('Profil {name} angelegt', { name: String(a.name) })
    case 'profile.rename': return t('{from} heißt jetzt {to}', { from: String(b.name), to: String(a.name) })
    case 'profile.describe': return t('Beschreibung von {name} geändert', { name: c.target.replace(/^profile /, '') })
    case 'profile.delete': return c.labels
      ? t('{name} gelöscht · Backup {file} · {n} Labels ohne Bot', { name: String(b.name), file: c.backup || '', n: c.labels })
      : t('{name} gelöscht · Backup {file}', { name: String(b.name), file: c.backup || '' })
    case 'profile.restore': return t('{name} aus dem Backup wiederhergestellt', { name: String(a.name) })
    case 'soul.set': return t('SOUL von {name} gespeichert', { name: c.target.replace(/^SOUL of /, '') })
  }
}
