// Settings → Agents (ADR 0040): the Hermes profiles of this backend's Hermes home, one compact row each (name,
// kind, a line about it, last session) with its default model on the right. The model list of a row is Hermes'
// model.options of THAT profile (the same list the new-chat picker shows, so models Hermes' static catalog
// does not know yet are there), plus "Eigene Modell-ID …" for an id the list does not show. A change is written
// by Hermes' CLI into that profile, read back and shown with an undo. Ace's row is the same value as the model
// in Settings → Ace (one source: Ace's profile). No profile is created, renamed or deleted here.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { AgentModelChange, AgentProfile, AgentProfilesView, ModelOptions } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { ModelPicker } from '@/components/ModelPicker'
import { agentModelOptions, loadAgentProfiles, setAgentModel } from '@/lib/store'
import { encodeChoice } from '@/lib/models'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { botName } from './SystemBotSection'

const CUSTOM = 'custom'
const KIND: Record<AgentProfile['kind'], { label: () => string; variant: BadgeVariant }> = {
  main: { label: () => t('Hauptprofil'), variant: 'info' },
  ace: { label: () => botName(), variant: 'success' },
  bot: { label: () => t('Bot'), variant: 'muted' },
  unused: { label: () => t('ungenutzt'), variant: 'outline' },
}

type Model = AgentProfile['model']
const modelText = (m: { model: string | null; provider?: string | null } | null) => (m?.model ? `${m.model}${m.provider ? ` (${m.provider})` : ''}` : t('keins'))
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

function AgentRow({ profile, options, onChanged }: { profile: AgentProfile; options: Options | undefined; onChanged: (v: AgentModelChange) => void }) {
  const [custom, setCustom] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [change, setChange] = useState<AgentModelChange | null>(null)
  const kind = KIND[profile.kind]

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
    profile.title && profile.title !== profile.name ? profile.title : '',
    profile.lastActive ? t('zuletzt aktiv {when}', { when: relTime(profile.lastActive) }) : profile.kind === 'main' ? '' : t('noch keine Sitzung'),
  ].filter(Boolean).join(' · ')
  const label = (
    <View className="flex-row flex-wrap items-center gap-2">
      <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{profile.name}</Text>
      <Badge variant={kind.variant} size="sm"><Text>{kind.label()}</Text></Badge>
    </View>
  )
  const description = (
    <View className="gap-0.5">
      {!!profile.description && <Text className="text-xs text-muted-foreground" numberOfLines={2}>{profile.description}</Text>}
      {!!meta && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{meta}</Text>}
      {profile.kind === 'ace' && <Text className="text-xs text-muted-foreground">{t('Dasselbe Modell wie unter {name}', { name: botName() })}</Text>}
    </View>
  )
  const current: Model = profile.model
  const value = current ? encodeChoice({ provider: current.provider || '', model: current.model }) : ''
  const fallback = current?.model || t('kein Modell gesetzt')
  const a11y = t('Modell von {name}', { name: profile.name })

  return (
    <View testID={`agent-row-${profile.name}`}>
      <SettingRow label={label} description={description} stack>
        {busy || options?.state === 'loading' || !options ? (
          <View className={cn('flex-row items-center gap-2', D ? 'h-8' : 'h-10')}><Spinner /><Text className="text-xs text-muted-foreground" numberOfLines={1}>{current?.model || ''}</Text></View>
        ) : options.state === 'ok' ? (
          <ModelPicker wide={D} options={options.options} value={value} onChange={pick} withDefault={false} extra={[{ value: CUSTOM, text: t('Eigene Modell-ID …') }]} fallbackLabel={fallback} testID={`agent-model-${profile.name}`} label={a11y} />
        ) : (
          <Button variant="outline" size="sm" onPress={() => setCustom(true)} accessibilityLabel={a11y} className={cn('justify-between', D ? 'max-w-60' : 'w-full')} testID={`agent-model-${profile.name}`}>
            <Text className="shrink" numberOfLines={1}>{fallback}</Text>
          </Button>
        )}
      </SettingRow>
      {options?.state === 'none' && !custom && <Text className="px-4 pb-2 text-xs text-muted-foreground">{t('Keine Modellliste für dieses Profil ({error}); eine Modell-ID geht trotzdem.', { error: options.error })}</Text>}
      {custom && <CustomModel profile={profile} onSave={(model, provider) => write({ model, provider })} onCancel={() => setCustom(false)} />}
      {!!change && (
        <View className="flex-row items-center gap-3 px-4 pb-3" testID={`agent-change-${profile.name}`}>
          <Text className="min-w-0 flex-1 text-xs text-muted-foreground" numberOfLines={2}>{t('Gesetzt: {now} · vorher {was}', { now: modelText(change.after), was: modelText(change.before) })}</Text>
          <Button size="sm" variant="ghost" onPress={undo} testID={`agent-undo-${profile.name}`}><Text>{t('Rückgängig')}</Text></Button>
        </View>
      )}
      {!!error && <Text className="px-4 pb-3 text-xs text-destructive" testID={`agent-error-${profile.name}`}>{error}</Text>}
    </View>
  )
}

export function AgentsSection() {
  const [view, setView] = useState<AgentProfilesView | null>(null)
  const [error, setError] = useState('')
  const [options, setOptions] = useState<Record<string, Options>>({})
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
  if (!view) return <Text className="text-sm text-muted-foreground">{t('Lädt …')}</Text>
  const onChanged = (r: AgentModelChange) => setView({ served: r.served, ace: r.ace, profiles: r.profiles })
  return (
    <SettingsGroup title={t('Hermes-Profile')} description={t('Das Standardmodell jedes Profils (model.default in seiner config.yaml). Die Liste ist die, die Hermes für dieses Profil anbietet.')} testID="agents-list">
      {view.profiles.map((p) => <AgentRow key={p.name} profile={p} options={options[p.name]} onChanged={onChanged} />)}
    </SettingsGroup>
  )
}
