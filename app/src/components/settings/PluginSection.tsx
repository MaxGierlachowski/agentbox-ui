// A Settings section a running plugin adds (ADR 0041), e.g. Settings → Paseo: the plugin sends a declarative view
// (shared/plugins.ts PluginSectionView: groups of rows with a switch, a select with a "custom …" entry, a button, a
// value or a QR code to scan with its link), the app renders it with Settings' own building blocks (SettingsGroup,
// SettingRow, Switch, the picker's menu on wide screens and a bottom sheet on a phone, the pairing QR code) and posts
// the row's action; the answer is the view afresh. A QR code (ADR 0054) only ever comes in such an answer: it is
// kept in this component's state and gone with the next load, nothing stores it.
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Check, ChevronDown, Copy, ExternalLink, Info } from 'lucide-react-native'
import type { PluginSectionView, SectionControl, SectionRow } from '@shared/plugins'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Notice } from '@/components/ui/notice'
import { Spinner } from '@/components/ui/spinner'
import { SectionLabel } from '@/components/ui/section-label'
import { BottomSheet, menuChoice } from '@/components/ui/bottom-sheet'
import { QrCode } from '@/components/devices/QrCode'
import { copyText } from '@/lib/clipboard'
import { openExternal } from '@/lib/desktop'
import { openMenu, type MenuItem } from '@/lib/menu'
import { loadPluginSection, runSectionAction } from '@/lib/plugins'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { SECTION_GAP } from '@/components/ui/page'

const CUSTOM = '\u0000custom'
/** A view that is still loading is asked for again this often, this many times. */
const RELOAD_MS = 2000
const RELOADS = 10
type Select = Extract<SectionControl, { kind: 'select' }>
type Qr = Extract<SectionControl, { kind: 'qr' }>

/** A code to scan (e.g. the Paseo app's pairing), and its link to copy or open for whoever reads this on the phone itself. */
function QrControl({ c, label, testID }: { c: Qr; label: string; testID: string }) {
  const { width } = useWindowDimensions()
  const size = D ? 200 : Math.min(240, width - 96)
  return (
    <View className={cn('gap-3', D ? 'flex-row items-start' : 'items-center')} testID={testID}>
      <QrCode qr={c.qr} size={size} label={label} testID={`${testID}-code`} />
      <View className={cn('gap-2', D ? 'min-w-0 flex-1' : 'self-stretch')}>
        <Text selectable className="rounded-lg bg-muted px-3 py-2 font-mono text-xs text-muted-foreground" numberOfLines={3} testID={`${testID}-link`}>{c.value}</Text>
        <View className={cn('flex-row flex-wrap gap-2', !D && 'justify-center')}>
          <Button variant="outline" size="sm" onPress={() => copyText(c.value)} testID={`${testID}-copy`}><Icon as={Copy} size={16} /><Text>{t('Link kopieren')}</Text></Button>
          <Button variant="outline" size="sm" onPress={() => { openExternal(c.value) }} testID={`${testID}-open`}><Icon as={ExternalLink} size={16} /><Text>{t('Link öffnen')}</Text></Button>
        </View>
      </View>
    </View>
  )
}

function SelectControl({ c, onPick, testID, label }: { c: Select; onPick: (value: string) => void; testID: string; label: string }) {
  const trigger = useRef<ComponentRef<typeof Pressable>>(null)
  const [sheet, setSheet] = useState(false)
  const { height } = useWindowDimensions()
  const current = c.options.find((o) => o.value === c.value)
  const text = current?.label || c.value || c.placeholder || '—'
  const entries = [...c.options.map((o) => ({ ...o })), ...(c.custom ? [{ value: CUSTOM, label: c.custom.label, group: undefined, hint: undefined }] : [])]
  const open = () => {
    if (!D) { setSheet(true); return }
    const items: MenuItem[] = []
    let group: string | undefined
    for (const o of entries) {
      if (o.value === CUSTOM) items.push('-')
      else if (o.group && o.group !== group) { group = o.group; items.push({ id: `group:${o.group}`, text: o.group, header: true }) }
      items.push({ id: o.value, text: o.label, checked: o.value === c.value, ...(o.hint ? { hint: o.hint } : {}) })
    }
    trigger.current?.measureInWindow((x, y, w, h) => openMenu(items, { x, y: y + h + 4, width: Math.max(w, 300) }, onPick))
  }
  return (
    <>
      <Button ref={trigger} variant="outline" size="sm" onPress={open} disabled={c.disabled} accessibilityRole="combobox" aria-expanded={sheet} accessibilityLabel={label} className={cn('justify-between', D ? 'max-w-72' : 'w-full')} testID={testID}>
        <Text className="shrink" numberOfLines={1}>{text}</Text>
        <Icon as={ChevronDown} size={14} tone="muted-foreground" />
      </Button>
      {!D && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)}>
          <SectionLabel className="mb-1 px-1">{label}</SectionLabel>
          <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
            {entries.map((o) => (
              <Pressable key={o.value} onPress={() => { setSheet(false); onPick(o.value) }} accessibilityRole="menuitem" {...menuChoice(o.value === c.value)}
                className={cn('min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent', o.value === CUSTOM && 'border-t border-border')}>
                <View className="flex-1">
                  <Text className="text-touch" numberOfLines={1}>{o.label}</Text>
                  {!!o.hint && <Text className="text-xs text-muted-foreground">{o.hint}</Text>}
                </View>
                {o.value === c.value && <Icon as={Check} size={18} tone="primary" />}
              </Pressable>
            ))}
          </ScrollView>
        </BottomSheet>
      )}
    </>
  )
}

function CustomValue({ c, onSave, onCancel, testID }: { c: Select; onSave: (value: string, label: string) => void; onCancel: () => void; testID: string }) {
  const [value, setValue] = useState('')
  const [label, setLabel] = useState('')
  const save = () => { if (value.trim()) onSave(value.trim(), label.trim()) }
  return (
    <View className={cn('gap-2 px-4 pb-3', D && 'flex-row items-center')} testID={testID}>
      <Input value={value} onChangeText={setValue} onSubmitEditing={save} placeholder={c.custom?.placeholder} autoCapitalize="none" autoCorrect={false} autoFocus className={cn('min-h-9', D && 'flex-1')} accessibilityLabel={c.custom?.label} testID={`${testID}-value`} />
      {!!c.custom?.labelPlaceholder && <Input value={label} onChangeText={setLabel} onSubmitEditing={save} placeholder={c.custom.labelPlaceholder} className={cn('min-h-9', D && 'w-44')} testID={`${testID}-label`} />}
      <View className="flex-row gap-2">
        <Button size="sm" onPress={save} disabled={!value.trim()} testID={`${testID}-save`}><Text>{t('Setzen')}</Text></Button>
        <Button size="sm" variant="ghost" onPress={onCancel}><Text>{t('Abbrechen')}</Text></Button>
      </View>
    </View>
  )
}

function Row({ row, run, busy }: { row: SectionRow; run: (action: string, input: Record<string, unknown>) => void; busy: boolean }) {
  const [custom, setCustom] = useState(false)
  const c = row.control
  const testID = `section-row-${row.id}`
  const input = (more: Record<string, unknown>) => ({ ...(row.input || {}), ...more })
  const label = (
    <View className="flex-row flex-wrap items-center gap-2">
      <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{row.label}</Text>
      {!!row.badge && <Badge variant={row.badge.tone === 'default' || !row.badge.tone ? 'muted' : row.badge.tone} size="sm"><Text>{row.badge.text}</Text></Badge>}
    </View>
  )
  return (
    <View testID={testID}>
      <SettingRow label={label} description={row.description} stack={c?.kind === 'qr' ? 'always' : c?.kind === 'select'}>
        {c?.kind === 'switch' && <Switch value={c.value} disabled={busy || c.disabled} onValueChange={(v) => run(c.action, input({ value: v }))} accessibilityLabel={row.label} testID={`${testID}-switch`} />}
        {c?.kind === 'select' && <SelectControl c={c} label={row.label} testID={`${testID}-select`} onPick={(v) => (v === CUSTOM ? setCustom(true) : v !== c.value && run(c.action, input({ value: v })))} />}
        {c?.kind === 'button' && <Button size="sm" variant={c.tone === 'danger' ? 'ghost' : 'outline'} disabled={busy} onPress={() => run(c.action, input({}))} testID={`${testID}-button`}><Text className={cn(c.tone === 'danger' && 'text-destructive')}>{c.label}</Text></Button>}
        {c?.kind === 'qr' && <QrControl c={c} label={row.label} testID={`${testID}-qr`} />}
        {c?.kind === 'text' && <Text selectable className={cn('max-w-72 text-right text-muted-foreground', c.mono ? 'font-mono text-xs' : D ? 'text-dense' : 'text-sm')} numberOfLines={2}>{c.value}</Text>}
      </SettingRow>
      {custom && c?.kind === 'select' && <CustomValue c={c} testID={`${testID}-custom`} onCancel={() => setCustom(false)} onSave={(value, l) => { setCustom(false); run(c.action, input({ value, ...(l ? { label: l } : {}) })) }} />}
    </View>
  )
}

export function PluginSection({ plugin, section }: { plugin: string; section: string }) {
  const [view, setView] = useState<PluginSectionView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    loadPluginSection(plugin, section).then((v) => { if (active) setView(v) }).catch((e) => { if (active) setError(String(e?.message || e)) })
    return () => { active = false }
  }, [plugin, section])
  const reloads = useRef(0)
  const loading = !!view?.loading && !busy && reloads.current < RELOADS
  useEffect(() => {
    if (!loading) return
    let active = true
    const timer = setTimeout(() => {
      reloads.current++
      loadPluginSection(plugin, section).then((v) => { if (active) setView(v) }).catch(() => {})
    }, RELOAD_MS)
    return () => { active = false; clearTimeout(timer) }
  }, [plugin, section, view, loading])
  const run = (action: string, input: Record<string, unknown>) => {
    setBusy(true); setError('')
    runSectionAction(plugin, section, action, input)
      .then((r) => { setView(r.view); setMessage(r.message || '') })
      .catch((e) => setError(String(e?.message || e)))
      .finally(() => setBusy(false))
  }
  if (!view) return <Text className="text-sm text-muted-foreground" testID="plugin-section-loading">{error ? t('Nicht geladen: {error}', { error }) : t('Lädt …')}</Text>
  return (
    <View className={SECTION_GAP} testID={`plugin-section-${plugin}-${section}`}>
      {!!view.notice && (
        <Notice tone={view.notice.tone} icon={Info} title={view.notice.title} testID="plugin-section-notice"
          right={view.notice.button ? <Button size="sm" variant="outline" disabled={busy} onPress={() => run(view.notice!.button!.action, {})} testID="plugin-section-notice-button"><Text>{view.notice.button.label}</Text></Button> : undefined}>
          {!!view.notice.text && <Text className="text-xs text-muted-foreground">{view.notice.text}</Text>}
        </Notice>
      )}
      {!!error && <Text className="text-sm text-destructive" testID="plugin-section-error">{error}</Text>}
      {!!message && !view.notice && <Text className="text-xs text-muted-foreground">{message}</Text>}
      {loading && <View className="flex-row items-center gap-2" testID="plugin-section-more"><Spinner /><Text className="text-xs text-muted-foreground">{t('Lädt …')}</Text></View>}
      {view.groups.filter((g) => g.rows.length).map((g) => (
        <SettingsGroup key={g.id} title={g.title} description={g.description} testID={`plugin-section-group-${g.id}`}>
          {g.rows.map((r) => <Row key={r.id} row={r} run={run} busy={busy} />)}
        </SettingsGroup>
      ))}
    </View>
  )
}
