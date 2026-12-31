// Settings → Ace → Datenquellen (ADR 0035): the MCP servers of your profile Ace may read, to decide better. Per
// server off (default) or read-only, never more. Every row opens its tool list ("Tools ansehen", 0.11.2): the read
// tools it grants or would grant and the ones that never are, with the reason, from Hermes' cache (reload asks the
// server). "Nur lesen" opens the same list with checkboxes; only "Freigeben" saves. Taking a source away saves at once.
// A granted source shows Hermes' trust tier and lets the user choose it ("Vertrauen"): automatic (= full),
// "ohne Rückfrage" (full) — both after a confirmation when they switch to full — or "mit Rückfrage" (untrusted:
// Ace's calls are refused). A grant from before that is still `untrusted` shows no choice selected until a click.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { Check, ChevronRight, Database, Minus, RefreshCw, X } from 'lucide-react-native'
import type { BotDataSource, BotSourceOverrides, BotSourceTool, BotSourceTrust, BotSourcesView } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { confirm } from '@/lib/confirm'
import { Segmented } from '@/components/ui/segmented'
import { Badge } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { loadBotSources, probeBotSource, recommendedBotSources, setBotSource, setBotSourceOverrides, setBotSourceTrust, useStore } from '@/lib/store'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { useSettled } from './Settled'

/** Why a tool is (not) granted, as the backend classifies it (server/src/system-bot-sources.mjs). */
const REASON: Record<string, string> = {
  'annotated read-only': 'vom Server als nur lesend markiert',
  'read-only server': 'Server ist nur lesend',
  'read tool by name': 'Lese-Tool laut Name',
  'handles secrets': 'berührt Geheimnisse',
  destructive: 'zerstörerisch',
  'name suggests a write': 'schreibt laut Name',
  'server marks it as not read-only': 'vom Server als schreibend markiert',
  'runs code or queries; only with a read-only annotation': 'führt Code oder Abfragen aus',
  'not recognisably read-only': 'nicht erkennbar nur lesend',
  'allowed by you': 'von dir erlaubt (lesend)',
  'excluded by you': 'von dir ausgeschlossen',
  'server configured read-only': 'Server read-only konfiguriert',
}

/** Why none of a server's tools can be granted, for its row (null: some can, or the tools are not known yet). */
export function noReadReason(source: BotDataSource): string | null {
  const tools = source.tools
  if (!tools || !tools.length || tools.some((x) => x.read)) return null
  if (tools.every((x) => x.reason === 'server marks it as not read-only')) return 'Server markiert alle Tools als schreibend'
  return 'Keins seiner Tools ist erkennbar nur lesend'
}

/** A tool's name and why it is (not) granted: side by side on a wide screen, the reason under the name on a phone. */
function ToolName({ name, reason, muted }: { name: string; reason: string; muted?: boolean }) {
  const why = <Text className="text-xs text-muted-foreground" numberOfLines={1}>{t(REASON[reason] || reason)}</Text>
  const label = <Text className={cn('font-mono', D ? 'text-xs' : 'text-sm', muted && 'text-muted-foreground', D && 'min-w-0 flex-1')} numberOfLines={1}>{name}</Text>
  return D
    ? <>{label}<View className="shrink-0">{why}</View></>
    : <View className="min-w-0 flex-1">{label}{why}</View>
}

/** A tool's row: name, reason, and its override button (allow a left-out tool, exclude a read one). */
function ToolRow({ x, source, edit, picked, onPick, onOverride, busy }: { x: BotSourceTool; source: BotDataSource; edit: boolean; picked: boolean; onPick: (v: boolean) => void; onOverride: (tool: string, how: 'allow' | 'deny' | 'clear') => void; busy: boolean }) {
  const granted = source.level === 'read' && source.granted.includes(x.name)
  const secret = x.reason === 'handles secrets'
  const destructive = x.reason === 'destructive' && !x.override
  return (
    <View className="flex-row items-center gap-2" testID={`bot-source-tool-${source.name}-${x.name}`}>
      {edit && x.read
        ? <Checkbox checked={picked} onCheckedChange={onPick} accessibilityLabel={x.name} testID={`bot-source-pick-${source.name}-${x.name}`} />
        : <Icon as={!x.read ? X : source.level === 'read' && !granted ? Minus : Check} size={14} tone={x.read && (source.level !== 'read' || granted) ? 'success' : 'muted-foreground'} />}
      <ToolName name={x.name} reason={x.override === 'allow' ? 'allowed by you' : x.override === 'deny' ? 'excluded by you' : x.override === 'server' ? 'server configured read-only' : x.reason} muted={!x.read} />
      {!edit && !secret && !(destructive && !x.read) && (
        x.override === 'allow' || x.override === 'deny'
          ? <Button variant="ghost" size="sm" disabled={busy} onPress={() => onOverride(x.name, 'clear')} testID={`bot-source-clear-${source.name}-${x.name}`}><Text className="text-xs">{t('Zurücksetzen')}</Text></Button>
          : x.read
            ? <Button variant="ghost" size="sm" disabled={busy} onPress={() => onOverride(x.name, 'deny')} testID={`bot-source-deny-${source.name}-${x.name}`}><Text className="text-xs">{t('Ausschließen')}</Text></Button>
            : <Button variant="ghost" size="sm" disabled={busy} onPress={() => onOverride(x.name, 'allow')} testID={`bot-source-allow-${source.name}-${x.name}`}><Text className="text-xs">{t('Trotzdem erlauben (lesend)')}</Text></Button>
      )}
    </View>
  )
}

/** The trust choice: automatic (full), one of the tiers, or `legacy` (an old untrusted grant, nothing chosen). */
type Choice = 'auto' | BotSourceTrust | 'legacy'

/** A trust tier in words, for the row and the choice. */
const TRUST_LABEL: Record<BotSourceTrust, string> = { full: 'Ohne Rückfrage', untrusted: 'Mit Rückfrage' }

/**
 * Hermes' trust tier of a granted source and the user's choice (ADR 0035 addendum). "Automatisch" is `full`.
 * `untrusted`: Hermes asks before each call and nobody answers in Ace's sessions, so his calls are refused.
 * Switching to `full` asks first. Only the granted read tools run either way. A grant from before without a choice
 * may still be `untrusted` (`legacy`): nothing is selected, the text says so, one choice fixes it.
 */
function TrustChoice({ bot, source, busy, onTrust }: { bot: string; source: BotDataSource; busy: boolean; onTrust: (trust: BotSourceTrust | null) => void }) {
  const small = D ? 'text-xs' : 'text-sm'
  const legacy = !source.trustChoice && source.trust === 'untrusted'
  const value: Choice = source.trustChoice || (legacy ? 'legacy' : 'auto')
  const pick = async (v: Choice) => {
    if (v === value || v === 'legacy') return
    const next = v === 'auto' ? null : v
    if (next !== 'untrusted' && source.trust !== 'full' && !(await confirm(
      t('{name} ohne Rückfrage nutzen lassen?', { name: source.name }),
      t('Agentbox führt {bot}s Aufrufe der {n} freigegebenen Lese-Tools dann aus, ohne zu fragen. Mehr als diese Tools darf {bot} weiterhin nicht: Schreibende, zerstörerische und Tools mit Geheimnissen bleiben aus.', { bot, n: source.granted.length }),
      t('Ohne Rückfrage')))) return
    onTrust(next)
  }
  const options: { id: Choice; label: string; testID: string }[] = [
    { id: 'auto', label: t('Automatisch ({tier})', { tier: t(TRUST_LABEL.full) }), testID: `bot-source-trust-auto-${source.name}` },
    { id: 'full', label: t(TRUST_LABEL.full), testID: `bot-source-trust-full-${source.name}` },
    { id: 'untrusted', label: t(TRUST_LABEL.untrusted), testID: `bot-source-trust-untrusted-${source.name}` },
  ]
  return (
    <View className="gap-1.5" testID={`bot-source-trust-${source.name}`}>
      <View className={cn('gap-2', D && 'flex-row items-center justify-between')}>
        <View className="min-w-0 flex-1">
          <Text className={cn('font-medium', small)}>{t('Vertrauensstufe')}</Text>
          <Text className="text-xs text-muted-foreground" testID={`bot-source-trust-now-${source.name}`}>
            {source.trust === 'full'
              ? t('Jetzt: ohne Rückfrage – Agentbox führt die freigegebenen Lese-Tools aus.')
              : legacy
                ? t('Jetzt: mit Rückfrage, aus einer älteren Freigabe – {bot}s Aufrufe werden abgelehnt. „Automatisch“ lässt sie ohne Rückfrage laufen.', { bot })
                : t('Jetzt: mit Rückfrage – in {bot}s Sitzungen antwortet niemand, seine Aufrufe werden abgelehnt.', { bot })}
          </Text>
        </View>
        {D ? <Segmented fit value={value} onChange={pick} options={options} /> : (
          // A phone has no room for three segments side by side: one row per choice, the chosen one checked.
          <View className="overflow-hidden rounded-lg border border-border">
            {options.map((o, i) => (
              <Pressable key={o.id} testID={o.testID} onPress={() => pick(o.id)} accessibilityRole="radio" accessibilityState={{ checked: value === o.id }} aria-checked={value === o.id}
                className={cn('h-11 flex-row items-center gap-2 px-3', i > 0 && 'border-t border-border', value === o.id && 'bg-muted')}>
                <Icon as={Check} size={14} tone={value === o.id ? 'foreground' : 'muted-foreground'} style={{ opacity: value === o.id ? 1 : 0 }} />
                <Text className={cn('text-dense', value === o.id ? 'font-medium' : 'text-muted-foreground')}>{o.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      {busy && <Text className="text-xs text-muted-foreground">{t('Speichert …')}</Text>}
    </View>
  )
}

/**
 * The tool list under a server, in every state, grouped (granted / read / your overrides / left out with the
 * reason) and searchable. `edit` (after switching to "Nur lesen", or "Auswahl ändern"): the read tools get
 * checkboxes ("alle lesenden auswählen") and the confirmation saves. Overrides save at once (0.12.0).
 */
function ToolList({ bot, source, edit, busy, onLoad, onEdit, onConfirm, onCancel, onOverrides, onTrust }: { bot: string; source: BotDataSource; edit: boolean; busy: boolean; onLoad: () => void; onEdit: () => void; onConfirm: (tools: string[]) => void; onCancel: () => void; onOverrides: (o: BotSourceOverrides) => void; onTrust: (trust: BotSourceTrust | null) => void }) {
  const all = source.tools || []
  const read = all.filter((x) => x.read)
  const granted = new Set(source.granted)
  const ov: BotSourceOverrides = source.overrides || { allow: [], deny: [], readOnlyServer: false }
  const [picked, setPicked] = useState<Set<string>>(() => new Set(source.level === 'read' ? source.granted : read.map((x) => x.name)))
  const [query, setQuery] = useState('')
  useEffect(() => { if (source.level !== 'read') setPicked(new Set(read.map((x) => x.name))) }, [source.toolsAt, source.tools?.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (n: string, v: boolean) => setPicked((s) => { const x = new Set(s); if (v) x.add(n); else x.delete(n); return x })
  const small = D ? 'text-xs' : 'text-sm'
  const none = noReadReason(source)
  const q = query.trim().toLowerCase()
  const shown = q ? all.filter((x) => x.name.toLowerCase().includes(q) || x.description.toLowerCase().includes(q)) : all
  const mine = shown.filter((x) => x.override === 'allow' || x.override === 'deny')
  const grantedNow = shown.filter((x) => x.read && !mine.includes(x) && source.level === 'read' && granted.has(x.name))
  const readRest = shown.filter((x) => x.read && !mine.includes(x) && !grantedNow.includes(x))
  const out = shown.filter((x) => !x.read && !mine.includes(x))
  const override = async (tool: string, how: 'allow' | 'deny' | 'clear') => {
    if (how === 'allow' && !(await confirm(t('{tool} trotzdem erlauben?', { tool }), t('Die Regel hat dieses Tool ausgeschlossen. {bot} darf es dann nutzen, als wäre es nur lesend. Erlaube es nur, wenn der Server es so konfiguriert hat, dass es nichts ändern kann.', { bot }), t('Erlauben')))) return
    const allow = ov.allow.filter((n) => n !== tool)
    const deny = ov.deny.filter((n) => n !== tool)
    if (how === 'allow') allow.push(tool)
    if (how === 'deny') deny.push(tool)
    onOverrides({ allow, deny, readOnlyServer: ov.readOnlyServer })
  }
  const serverSwitch = async (v: boolean) => {
    if (v && !(await confirm(t('Alle Tools von {name} erlauben?', { name: source.name }), t('Nur, wenn der Server selbst read-only konfiguriert ist (z. B. eine Datenbank mit Lese-Rechten). Dann darf {bot} alle Tools außer zerstörerischen und solchen mit Geheimnissen nutzen.', { bot }), t('Alle erlauben')))) return
    onOverrides({ ...ov, readOnlyServer: v })
  }
  const group = (title: string, list: BotSourceTool[], id: string) => !!list.length && (
    <View className="gap-1 pt-1" testID={`bot-source-group-${id}-${source.name}`}>
      <Text className="text-xs font-medium text-muted-foreground">{t(title, { n: list.length })}</Text>
      {list.map((x) => <ToolRow key={x.name} x={x} source={source} edit={edit} picked={picked.has(x.name)} onPick={(v) => toggle(x.name, v)} onOverride={override} busy={busy} />)}
    </View>
  )
  const title = !source.tools
    ? t('Die Tools von {name} sind noch nicht bekannt', { name: source.name })
    : none ? t('{name}: kein Tool erkennbar nur lesend', { name: source.name })
      : edit ? t('Welche Lese-Tools {bot} nutzen darf', { bot })
        : source.level === 'read' ? t('Freigegeben: {n} von {r} Lese-Tools', { n: source.granted.length, r: read.length })
          : t('Würde freigeben: {r} von {n} Tools, nur lesend', { r: read.length, n: all.length })
  return (
    <View className="mx-4 mb-3" testID={`bot-source-${edit ? 'review' : 'tools'}-${source.name}`}>
      <Notice
        icon={Database}
        title={title}
        right={source.tools ? <Button variant="ghost" size="icon" onPress={onLoad} disabled={busy} accessibilityLabel={t('Tools neu laden')} testID={`bot-source-reload-${source.name}`}><Icon as={RefreshCw} size={14} tone="muted-foreground" /></Button> : undefined}
      >
        {!source.tools && (
          <>
            <Text className={cn('text-muted-foreground', small)}>{t('Für diesen Server gibt es noch keine Toolliste. Agentbox kann den Server einmal starten und seine Tools abfragen; freigegeben wird dabei nichts.')}</Text>
            <View className="flex-row gap-2">
              <Button size="sm" onPress={onLoad} disabled={busy} testID={`bot-source-load-${source.name}`}><Text>{busy ? t('Lädt …') : t('Tools laden')}</Text></Button>
              {edit && <Button size="sm" variant="ghost" onPress={onCancel} testID={`bot-source-cancel-${source.name}`}><Text>{t('Abbrechen')}</Text></Button>}
            </View>
          </>
        )}
        {!!source.tools && (
          <>
            {!edit && source.level === 'read' && <TrustChoice bot={bot} source={source} busy={busy} onTrust={onTrust} />}
            {!!none && <Text className={cn('text-muted-foreground', small)} testID={`bot-source-none-${source.name}`}>{t(none)}{'. '}{t('Ist der Server selbst read-only konfiguriert, kannst du ihn unten trotzdem freigeben.')}</Text>}
            <View className="flex-row items-center justify-between gap-3" testID={`bot-source-server-ro-${source.name}`}>
              <View className="min-w-0 flex-1">
                <Text className={cn('font-medium', small)}>{t('Server ist read-only konfiguriert – alle Tools erlauben')}</Text>
                <Text className="text-xs text-muted-foreground">{t('Außer zerstörerischen und solchen mit Geheimnissen. Nur für Server, die selbst nichts ändern können.')}</Text>
              </View>
              <Switch value={ov.readOnlyServer} onValueChange={serverSwitch} disabled={busy} testID={`bot-source-server-ro-switch-${source.name}`} />
            </View>
            {all.length > 12 && <Input value={query} onChangeText={setQuery} placeholder={t('Tools suchen')} testID={`bot-source-search-${source.name}`} />}
            {group('Deine Ausnahmen ({n})', mine, 'mine')}
            {group('Freigegeben ({n})', grantedNow, 'granted')}
            {group(source.level === 'read' ? 'Lesend, nicht freigegeben ({n})' : 'Lesend ({n})', readRest, 'read')}
            {group('Ausgeschlossen ({n})', out, 'excluded')}
            <Text className="text-xs text-muted-foreground">{source.toolsFrom === 'cache' ? t('Toolliste aus dem Cache{at}', { at: source.toolsAt ? ` · ${relTime(Date.parse(source.toolsAt) / 1000)}` : '' }) : t('Toolliste gerade abgefragt')}</Text>
            {edit && (
              <Text className={cn('text-muted-foreground', small)} testID={`bot-source-confirm-trust-${source.name}`}>
                {source.trustChoice === 'untrusted' ? t('Du hast „Mit Rückfrage“ gewählt: {bot}s Aufrufe werden abgelehnt.', { bot }) : t('Die freigegebenen Lese-Tools laufen dann ohne Rückfrage.')}
              </Text>
            )}
            {edit && (
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" onPress={() => onConfirm([...picked])} disabled={busy || !picked.size} testID={`bot-source-confirm-${source.name}`}><Text>{t('Freigeben ({n} Tools)', { n: picked.size })}</Text></Button>
                <Button size="sm" variant="outline" onPress={() => setPicked(new Set(read.map((x) => x.name)))} disabled={busy} testID={`bot-source-all-${source.name}`}><Text>{t('Alle lesenden auswählen')}</Text></Button>
                <Button size="sm" variant="ghost" onPress={onCancel} testID={`bot-source-cancel-${source.name}`}><Text>{t('Abbrechen')}</Text></Button>
              </View>
            )}
            {!edit && !!read.length && (
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" variant="outline" onPress={onEdit} testID={`bot-source-edit-${source.name}`}><Text>{source.level === 'read' ? t('Auswahl ändern') : t('Nur lesen freigeben …')}</Text></Button>
              </View>
            )}
          </>
        )}
      </Notice>
    </View>
  )
}
export function BotDataSources({ name }: { name: string }) {
  const onBox = useStore((st) => st.backend?.install === 'agentbox')
  const [view, setView] = useState<BotSourcesView | null>(null)
  const [error, setError] = useState('')
  // The server whose tool list is open, and whether it is the confirmation (checkboxes) or just the list.
  const [open, setOpen] = useState<{ name: string; edit: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useSettled(!!view || !!error)
  useEffect(() => { loadBotSources().then(setView).catch((e) => setError(String(e?.message || e))) }, [])
  const run = (n: string, p: Promise<BotSourcesView>, close = false) => {
    setBusy(n); setError('')
    return p.then((v) => { setView((old) => ({ ...old, ...v })); if (close) setOpen(null) }).catch((e) => setError(String(e?.message || e))).finally(() => setBusy(null))
  }
  const sources = view?.sources || []
  // "Empfohlen": count first, say what it grants, then grant.
  const recommend = async () => {
    setBusy('*'); setError('')
    try {
      const { summary } = await recommendedBotSources(false)
      if (!summary?.servers.length) return
      const ok = await confirm(t('Empfohlene Datenquellen freigeben?'), t('{n} Server mit zusammen {r} lesenden von {all} Tools: {list}. Alles nur lesend; du kannst jede Quelle danach einzeln ändern. Die freigegebenen Lese-Tools laufen dann ohne Rückfrage.', { n: summary.servers.length, r: summary.read, all: summary.total, list: summary.servers.map((x) => `${x.name} (${x.read})`).join(', ') }), t('Freigeben'))
      if (ok) { const v = await recommendedBotSources(true); setView((old) => ({ ...old, ...v })) }
    } catch (e) { setError(String((e as Error)?.message || e)) } finally { setBusy(null) }
  }
  return (
    <SettingsGroup
      title={t('Datenquellen')}
      description={t('Was {name} außer dem Board lesen darf, um besser zu entscheiden: MCP-Server deines Profils, nur ihre Lese-Tools. Schreiben, Senden und Ausführen bleiben in seinem Profil immer aus.', { name })}
      testID="bot-sources"
    >
      {!!error && <SettingRow label={<Text className="text-sm text-destructive" testID="bot-sources-error">{error}</Text>} />}
      {!view && !error && <SettingRow label={t('Lädt …')} />}
      {view && view.own === false && <SettingRow label={t('Noch kein eigenes Profil')} description={t('Datenquellen lassen sich freigeben, sobald {name} eingeschaltet ist und sein Profil angelegt hat.', { name })} />}
      {view && !sources.length && <SettingRow label={t('Dein Profil hat keine MCP-Server')} />}
      {view && view.own !== false && sources.some((s) => s.tools?.some((x) => x.read)) && (
        <SettingRow label={t('Empfohlen')} description={t('Alle lesenden Tools aller bekannten Server auf einmal freigeben – statt 200 Tools einzeln durchzugehen. Schreibende, zerstörerische und Tools mit Geheimnissen bleiben aus.')} testID="bot-sources-recommended" stack>
          <Button size="sm" variant="outline" disabled={!!busy} onPress={recommend} testID="bot-sources-recommended-apply"><Text>{t('Empfohlene freigeben …')}</Text></Button>
        </SettingRow>
      )}
      {sources.map((s) => {
        const readN = s.tools?.filter((x) => x.read).length
        const none = noReadReason(s)
        const desc = s.level === 'read'
          ? [t('Nur lesen: {n} Tools', { n: s.granted.length }), s.trust === 'full' ? t('ohne Rückfrage') : t('mit Rückfrage: {name}s Aufrufe werden abgelehnt', { name })].join(' · ')
          : [t('Aus'), none ? t(none) : s.tools ? t('{r} von {n} Tools wären lesend', { r: readN ?? 0, n: s.tools.length }) : t('Tools noch nicht geladen'), !s.enabledForUser ? t('in deinem Profil aus') : ''].filter(Boolean).join(' · ')
        const shown = open?.name === s.name ? open : null
        return (
          <View key={s.name} testID={`bot-source-${s.name}`}>
            <SettingRow
              label={(
                <Pressable onPress={() => setOpen(shown ? null : { name: s.name, edit: false })} accessibilityRole="button" accessibilityLabel={t('Tools von {name} ansehen', { name: s.name })} className="flex-row flex-wrap items-center gap-1.5" testID={`bot-source-open-${s.name}`}>
                  <Icon as={ChevronRight} size={14} tone="muted-foreground" style={{ transform: [{ rotate: shown ? '90deg' : '0deg' }] }} />
                  <Text className={cn('font-mono font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{s.name}</Text>
                  {s.level === 'read' && <Badge variant="success" size="sm"><Text>{t('Nur lesen')}</Text></Badge>}
                  {s.level === 'read' && s.trust === 'untrusted' && <Badge variant="warning" size="sm" testID={`bot-source-refused-${s.name}`}><Text>{t('Aufrufe abgelehnt')}</Text></Badge>}
                  {s.login === 'signed-out' && <Badge variant="warning" size="sm" testID={`bot-source-signed-out-${s.name}`}><Text>{t('Nicht angemeldet')}</Text></Badge>}
                </Pressable>
              )}
              description={s.login === 'signed-out' && onBox ? `${desc}\n${t('Melde dich unter „Apps und Dienste“ einmal an. {name} nutzt dann deine Anmeldung.', { name })}` : desc}
              stack
            >
              {/* A phone in German has no room for both buttons and the choice side by side: the choice then goes below. */}
              <View className={cn('flex-row items-center gap-2', !D && 'flex-wrap justify-between')}>
              {s.login === 'signed-out' && onBox && (
                <Button variant="outline" size="sm" onPress={() => router.push('/settings?section=apps')} testID={`bot-source-sign-in-${s.name}`}><Text>{t('Anmelden')}</Text></Button>
              )}
              <Button variant="ghost" size="sm" onPress={() => setOpen(shown ? null : { name: s.name, edit: false })} testID={`bot-source-toggle-${s.name}`}><Text>{shown ? t('Tools ausblenden') : t('Tools ansehen')}</Text></Button>
              <Segmented fit
                value={shown?.edit ? 'read' : s.level}
                onChange={(v) => { if (v === 'off') { setOpen(null); if (s.level === 'read') run(s.name, setBotSource(s.name, 'off')) } else setOpen({ name: s.name, edit: true }) }}
                options={[{ id: 'off', label: t('Aus'), testID: `bot-source-off-${s.name}` }, { id: 'read', label: t('Nur lesen'), testID: `bot-source-read-${s.name}` }]}
              />
              </View>
            </SettingRow>
            {!!shown && (
              <ToolList key={`${s.name}-${s.toolsAt}-${shown.edit}`} bot={name} source={s} edit={shown.edit} busy={busy === s.name}
                onLoad={() => run(s.name, probeBotSource(s.name))}
                onEdit={() => setOpen({ name: s.name, edit: true })}
                onConfirm={(tools) => run(s.name, setBotSource(s.name, 'read', tools), true)}
                onCancel={() => setOpen(s.level === 'read' ? { name: s.name, edit: false } : null)}
                onOverrides={(o) => run(s.name, setBotSourceOverrides(s.name, o))}
                onTrust={(v) => run(s.name, setBotSourceTrust(s.name, v))} />
            )}
          </View>
        )
      })}
    </SettingsGroup>
  )
}
