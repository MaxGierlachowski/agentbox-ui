// One plugin's settings, inside Settings → Plugins: a form generated from its manifest (string, number,
// boolean, enum, list, secret; a field with `when` only while other fields have those values), what it may do
// (capabilities), its account connection (oauth block, OAuthConnection), switching it on/off, and its upkeep
// (reload, logs, remove); a bundled plugin with a host part also lists the state of its building blocks
// (PluginInfo.checks) with a fix button where the backend can set one up itself. Secrets are write-only: the app shows whether one is set, never its value.
import { useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ArrowLeft, Check, ChevronRight, CircleCheck, CircleDashed, CircleMinus, CircleX, KeyRound, RotateCw, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react-native'
import type { PluginCheck, PluginInfo, SettingDef } from '@shared/plugins'
import type { IconTone } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/segmented'
import { Notice } from '@/components/ui/notice'
import { useConsent } from '@/components/plugins/PluginSettings'
import { TechnicalDetails } from '@/components/plugins/TechnicalDetails'
import { capabilityLabel, pluginDescription, pluginIcon, reloadPlugin, runPluginCheck, updatePlugin, whenHolds } from '@/lib/plugins'
import { closeSettings } from '@/lib/nav'
import { toast, useStore } from '@/lib/store'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { PluginState, SourceBadge, askRemove } from './PluginsSection'
import { LogLines } from './LogsDialog'
import { OAuthConnection } from './OAuthConnection'
import { SECTION_GAP } from '@/components/ui/page'

type Values = Record<string, unknown>
/** A manifest's texts are translation keys (a key the app does not know is shown as it is). */
const tr = (s?: string) => (s ? t(s) : undefined)
const asText = (def: SettingDef, v: unknown) => (def.type === 'string[]' ? (Array.isArray(v) ? v.join('\n') : '') : v == null ? '' : String(v))

function Field({ def, value, onChange, secret, onSecret, configured }: { def: SettingDef; value: unknown; onChange: (v: unknown) => void; secret: string | null | undefined; onSecret: (v: string | null | undefined) => void; configured: boolean }) {
  if (def.type === 'boolean') {
    return <SettingRow label={t(def.label)} description={tr(def.description)}><Switch value={!!value} onValueChange={onChange} accessibilityLabel={t(def.label)} /></SettingRow>
  }
  if (def.type === 'enum') {
    const options = def.options || []
    return (
      <SettingRow label={t(def.label)} description={tr(def.description)} stack>
        {options.length <= 4 ? (
          <Segmented fit value={String(value ?? '')} options={options.map((o) => ({ id: o.value, label: t(o.label) }))} onChange={onChange} />
        ) : (
          <View className="flex-row flex-wrap justify-end gap-1.5">
            {options.map((o) => (
              <Pressable accessibilityRole="button" key={o.value} onPress={() => { haptic('select'); onChange(o.value) }} className={cn('flex-row items-center gap-1 rounded-md border px-2.5', D ? 'h-7' : 'h-11', value === o.value ? 'border-primary bg-primary/10' : 'border-border')}>
                {value === o.value && <Icon as={Check} size={12} tone="primary" />}
                <Text className={D ? 'text-xs' : 'text-sm'}>{t(o.label)}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </SettingRow>
    )
  }
  if (def.type === 'secret') {
    return (
      <SettingRow
        label={t(def.label)}
        description={(
          <View className="gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <Icon as={KeyRound} size={12} tone="muted-foreground" />
              <Text className="text-xs text-muted-foreground" testID={`secret-state-${def.key}`}>{secret === null ? t('wird gelöscht') : configured ? t('gesetzt (wird nie angezeigt)') : t('nicht gesetzt')}</Text>
            </View>
            {!!def.description && <Text className="text-xs text-muted-foreground">{tr(def.description)}</Text>}
          </View>
        )}
        stack
      >
        <View className="flex-row items-center gap-2">
          <Input className={D ? 'w-64' : 'flex-1'} secureTextEntry autoCapitalize="none" autoCorrect={false} value={secret || ''} onChangeText={(v) => onSecret(v || undefined)} placeholder={configured ? t('Neuen Wert eingeben, um ihn zu ersetzen') : (def.placeholder ? t(def.placeholder) : t('Wert eingeben'))} accessibilityLabel={t(def.label)} />
          {configured && secret !== null && <Button variant="ghost" size="sm" onPress={() => onSecret(null)}><Text>{t('Löschen')}</Text></Button>}
        </View>
      </SettingRow>
    )
  }
  const multiline = def.type === 'string[]' || !!def.multiline
  const input = (
    <Input
      value={asText(def, value)}
      onChangeText={(v) => onChange(def.type === 'string[]' ? v.split('\n') : v)}
      keyboardType={def.type === 'number' ? 'numeric' : 'default'}
      multiline={multiline}
      placeholder={def.placeholder ? t(def.placeholder) : def.type === 'string[]' ? t('Ein Eintrag pro Zeile') : undefined}
      autoCapitalize="none"
      className={cn(multiline ? 'min-h-24 py-2' : D && (def.type === 'number' ? 'w-24' : 'w-64'))}
      style={multiline ? { textAlignVertical: 'top' } : undefined}
      accessibilityLabel={t(def.label)}
    />
  )
  if (multiline) {
    return (
      <View className="gap-2 px-4 py-3">
        <View className="gap-0.5">
          <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{t(def.label)}</Text>
          {!!def.description && <Text className="text-xs text-muted-foreground">{tr(def.description)}</Text>}
        </View>
        {input}
      </View>
    )
  }
  return <SettingRow label={t(def.label)} description={tr(def.description)} stack>{input}</SettingRow>
}

/** Desktop: "Plugins › Name" above the page; a phone shows the name in its screen header. */
function Crumbs({ p }: { p: PluginInfo }) {
  return (
    <View className="flex-row items-center gap-1">
      <Button variant="ghost" size="sm" onPress={closeSettings} accessibilityLabel={t('Zurück zu Plugins')} testID="plugin-settings-back" {...({ dataSet: { tip: `${t('Zurück')}  Esc` } } as object)}>
        <Icon as={ArrowLeft} size={14} /><Text>{t('Plugins')}</Text>
      </Button>
      <Icon as={ChevronRight} size={14} tone="muted-foreground" />
      <Text className="text-dense text-muted-foreground">{p.name}</Text>
    </View>
  )
}

const CHECK_LOOK: Record<PluginCheck['state'], { icon: LucideIcon; tone: IconTone }> = {
  ok: { icon: CircleCheck, tone: 'success-foreground' },
  warn: { icon: TriangleAlert, tone: 'warning-foreground' },
  error: { icon: CircleX, tone: 'destructive' },
  off: { icon: CircleMinus, tone: 'muted-foreground' },
  pending: { icon: CircleDashed, tone: 'muted-foreground' },
}

/** One building block: its state, what the backend found, and a fix it can run itself (may take minutes: installs). */
function CheckRow({ plugin, c }: { plugin: string; c: PluginCheck }) {
  const [busy, setBusy] = useState(false)
  const look = CHECK_LOOK[c.state] || CHECK_LOOK.pending
  return (
    <View className={cn('flex-row items-start gap-3 px-4', D ? 'py-2' : 'py-2.5')} testID={`plugin-check-${c.id}`}>
      <Icon as={look.icon} size={15} tone={look.tone} style={{ marginTop: 2 }} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className={D ? 'text-dense' : 'text-sm'}>{c.label}</Text>
        {!!c.detail && <Text className="text-xs text-muted-foreground">{c.detail}</Text>}
      </View>
      {!!c.action && (
        <Button variant="outline" size="sm" disabled={busy} testID={`plugin-check-${c.id}-action`} onPress={async () => { haptic(); setBusy(true); await runPluginCheck(plugin, c.id, c.action!.id); setBusy(false) }}>
          {busy && <Spinner />}<Text>{c.action.label}</Text>
        </Button>
      )}
    </View>
  )
}

export function PluginSettingsPage({ id }: { id: string }) {
  const p = useStore((s) => s.plugins.find((x) => x.id === id))
  const [values, setValues] = useState<Values>({})
  const [secrets, setSecrets] = useState<Record<string, string | null | undefined>>({})
  const [saving, setSaving] = useState(false)
  const [logs, setLogs] = useState(false)
  const { ask, node } = useConsent()
  useEffect(() => { if (p) setValues(p.values) }, [p?.id])
  const dirty = useMemo(() => !!p && (p.settings.some((d) => d.type !== 'secret' && JSON.stringify(values[d.key]) !== JSON.stringify(p.values[d.key])) || Object.values(secrets).some((v) => v !== undefined)), [p, values, secrets])

  if (!p) {
    return (
      <View className="items-start gap-3" testID="plugin-settings-missing">
        <Text className="text-muted-foreground">{t('Plugin nicht gefunden')}</Text>
        <Button variant="outline" onPress={closeSettings}><Text>{t('Zurück')}</Text></Button>
      </View>
    )
  }
  const save = async () => {
    setSaving(true)
    const settings: Values = {}
    for (const d of p.settings) {
      if (d.type === 'secret' || JSON.stringify(values[d.key]) === JSON.stringify(p.values[d.key])) continue
      const v = values[d.key]
      settings[d.key] = d.type === 'string[]' ? (v as string[]).map((x) => x.trim()).filter(Boolean) : d.type === 'number' ? Number(v) : v
    }
    const sec = Object.fromEntries(Object.entries(secrets).filter(([, v]) => v !== undefined)) as Record<string, string | null>
    const next = await updatePlugin(p.id, { ...(Object.keys(settings).length ? { settings } : {}), ...(Object.keys(sec).length ? { secrets: sec } : {}) })
    setSaving(false)
    if (next) { setValues(next.values); setSecrets({}); toast(t('Gespeichert'), 'success') }
  }
  const missing = p.capabilities.filter((c) => !p.granted.includes(c))
  const form = (
    <View className="gap-3" testID="plugin-settings-form">
      <SettingsGroup title={t('Einstellungen')} description={p.ownerOnly ? t('Nur wer die Box besitzt, kann das verbinden und ändern.') : undefined} testID="plugin-settings-group">
        {p.settings.filter((d) => whenHolds(d.when, values)).map((d) => (
          <Field
            key={d.key}
            def={d}
            value={values[d.key]}
            onChange={(v) => setValues((x) => ({ ...x, [d.key]: v }))}
            secret={secrets[d.key]}
            onSecret={(v) => setSecrets((x) => ({ ...x, [d.key]: v }))}
            configured={!!(p.values[d.key] as { configured?: boolean } | undefined)?.configured}
          />
        ))}
      </SettingsGroup>
      <View className="flex-row justify-end">
        <Button disabled={!dirty || saving} onPress={save} testID="plugin-settings-save"><Text>{saving ? t('Speichert …') : t('Speichern')}</Text></Button>
      </View>
    </View>
  )

  return (
    <View className={SECTION_GAP} testID="plugin-settings-page">
      {D && <Crumbs p={p} />}
      <View className="flex-row items-start gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-xl border border-border bg-muted"><Icon as={pluginIcon(p.icon)} size={22} /></View>
        <View className="min-w-0 flex-1 gap-1">
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <Text className="text-lg font-semibold tracking-tight">{p.name}</Text>
            <Text className="text-xs tabular-nums text-muted-foreground">v{p.version}</Text>
            <SourceBadge p={p} />
          </View>
          <PluginState p={p} />
        </View>
        <Switch value={p.enabled} onValueChange={(on) => { if (!on) updatePlugin(p.id, { enabled: false }); else ask(p) }} accessibilityLabel={p.enabled ? t('ausschalten') : t('einschalten')} testID="plugin-settings-toggle" />
      </View>
      {!!p.description && <Text className="text-sm text-muted-foreground">{pluginDescription(p)}</Text>}
      {/* A running plugin's own word on its connection (e.g. the account a token belongs to): checked right after saving. */}
      {!!p.message && p.state === 'ok' && p.enabled && (
        <View className="flex-row items-center gap-2" testID="plugin-state-ok">
          <Icon as={Check} size={14} tone="success-foreground" />
          <Text className="min-w-0 flex-1 text-sm text-success-foreground">{p.message}</Text>
        </View>
      )}
      {!!p.message && p.state !== 'ok' && (
        <Notice tone={p.state === 'error' ? 'danger' : p.state === 'starting' ? 'info' : 'warning'} icon={p.state === 'starting' ? CircleDashed : TriangleAlert} title={p.state === 'consent' ? t('Braucht noch deine Zustimmung.') : p.message} testID="plugin-state-message">
          {p.state === 'error' && <Pressable accessibilityRole="button" onPress={() => setLogs(true)}><Text className="text-xs text-muted-foreground underline">{t('Logs anzeigen')}</Text></Pressable>}
        </Notice>
      )}

      {!!p.checks?.length && (
        <SettingsGroup title={t('Status')} testID="plugin-checks">
          {p.checks.map((c) => <CheckRow key={c.id} plugin={p.id} c={c} />)}
        </SettingsGroup>
      )}

      <SettingsGroup title={t('Darf')} description={p.requires.hermesPlugins.length ? t('Braucht diese Erweiterungen: {list}', { list: p.requires.hermesPlugins.join(', ') }) : undefined} testID="plugin-capabilities">
        {p.capabilities.length === 0 && <SettingRow label={t('nichts außer seine Ansicht zeigen')} />}
        {p.capabilities.map((c) => (
          <SettingRow
            key={c}
            label={<Text className={cn(D ? 'text-dense' : 'text-sm', !p.granted.includes(c) && 'text-muted-foreground')}>{capabilityLabel(c, p.oauth, p)}</Text>}
          >
            <Text className="text-xs text-muted-foreground">{p.granted.includes(c) ? t('erlaubt') : t('nicht erlaubt')}</Text>
          </SettingRow>
        ))}
      </SettingsGroup>
      {p.enabled && missing.length > 0 && (
        <Button className="self-start" onPress={() => updatePlugin(p.id, { consent: p.capabilities, ...(p.hosts ? { consentHosts: p.hosts } : {}) })}><Text>{t('Zustimmen')}</Text></Button>
      )}

      {/* A plugin with building blocks sets itself up: its own settings are for people who know the parts. An owner-only
          one (ADR 0058) is connected through its settings (an access token): they stay in view. */}
      {p.settings.length > 0 && (!p.checks || p.ownerOnly) && form}
      {!!p.checks && (
        <TechnicalDetails testID="plugin-details">
          <View className={SECTION_GAP}>
            <Text selectable className="text-xs text-muted-foreground">{[p.description, p.tech, ...p.checks.map((c) => c.tech && `${c.label}: ${c.tech}`)].filter(Boolean).join('\n')}</Text>
            {!p.ownerOnly && form}
          </View>
        </TechnicalDetails>
      )}

      {!!p.oauth && whenHolds(p.oauth.when, values) && <OAuthConnection p={p} unsaved={dirty} />}

      <SettingsGroup title={t('Wartung')}>
        <SettingRow label={t('Neu laden')} description={t('Stoppt das Plugin, lädt seinen Code neu und startet es wieder, ohne das Backend neu zu starten.')}>
          <Button variant="outline" size="sm" onPress={() => reloadPlugin(p.id)} testID="plugin-reload"><Icon as={RotateCw} size={14} /><Text>{t('Neu laden')}</Text></Button>
        </SettingRow>
        <SettingRow label={t('Logs und Fehler')} description={t('Die letzten Meldungen des Plugins')}>
          <Button variant="outline" size="sm" onPress={() => setLogs((x) => !x)} testID="plugin-logs-toggle"><Text>{logs ? t('Ausblenden') : t('Anzeigen')}</Text></Button>
        </SettingRow>
        {logs && <View className="px-4 pb-4"><LogLines plugin={p} /></View>}
        {p.source === 'installed' ? (
          <SettingRow label={t('Entfernen')} description={p.installed ? t('Installiert von {from}', { from: p.installed.from }) : undefined}>
            <Button variant="destructive" size="sm" onPress={async () => { if (await askRemove(p)) closeSettings() }} testID="plugin-remove"><Icon as={Trash2} size={14} tone="primary-foreground" /><Text>{t('Entfernen …')}</Text></Button>
          </SettingRow>
        ) : (
          <SettingRow label={t('Gebündelt')} description={t('Kommt mit dem Backend und lässt sich nur ausschalten.')} />
        )}
      </SettingsGroup>
      {node}
    </View>
  )
}
