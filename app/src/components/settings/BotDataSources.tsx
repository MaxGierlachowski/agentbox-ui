// Settings → Mat → Datenquellen (ADR 0035): the MCP servers of your profile Mat may read, to decide better. Per
// server off (default) or read-only, never more. Every row opens its tool list ("Tools ansehen", 0.11.2): the read
// tools it grants or would grant and the ones that never are, with the reason, from Hermes' cache (reload asks the
// server). "Nur lesen" opens the same list with checkboxes; only "Freigeben" saves. Taking a source away saves at once.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check, ChevronRight, Database, Minus, RefreshCw, X } from 'lucide-react-native'
import type { BotDataSource, BotSourcesView } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Checkbox } from '@/components/ui/checkbox'
import { Segmented } from '@/components/ui/segmented'
import { Badge } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { loadBotSources, probeBotSource, setBotSource } from '@/lib/store'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'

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

/**
 * The tool list under a server, in every state: the read tools it grants or would grant and the ones that stay
 * out with the reason. `edit` (after switching to "Nur lesen", or "Auswahl ändern"): the read tools get checkboxes
 * and the confirmation saves. Tools come from Hermes' cache; reload asks the server itself.
 */
function ToolList({ bot, source, edit, busy, onLoad, onEdit, onConfirm, onCancel }: { bot: string; source: BotDataSource; edit: boolean; busy: boolean; onLoad: () => void; onEdit: () => void; onConfirm: (tools: string[]) => void; onCancel: () => void }) {
  const read = (source.tools || []).filter((x) => x.read)
  const out = (source.tools || []).filter((x) => !x.read)
  const granted = new Set(source.granted)
  const [picked, setPicked] = useState<Set<string>>(() => new Set(source.level === 'read' ? source.granted : read.map((x) => x.name)))
  useEffect(() => { if (source.level !== 'read') setPicked(new Set(read.map((x) => x.name))) }, [source.toolsAt, source.tools?.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (n: string, v: boolean) => setPicked((s) => { const x = new Set(s); if (v) x.add(n); else x.delete(n); return x })
  const small = D ? 'text-xs' : 'text-sm'
  const none = noReadReason(source)
  const title = !source.tools
    ? t('Die Tools von {name} sind noch nicht bekannt', { name: source.name })
    : none ? t('{name} kann nicht freigegeben werden', { name: source.name })
    : edit ? t('Welche Lese-Tools {bot} nutzen darf', { bot })
      : source.level === 'read' ? t('Freigegeben: {n} von {r} Lese-Tools', { n: source.granted.length, r: read.length })
        : t('Würde freigeben: {r} von {n} Tools, nur lesend', { r: read.length, n: source.tools.length })
  return (
    <View className="mx-4 mb-3" testID={`bot-source-${edit ? 'review' : 'tools'}-${source.name}`}>
      <Notice
        icon={Database}
        title={title}
        right={source.tools ? <Button variant="ghost" size="icon" onPress={onLoad} disabled={busy} accessibilityLabel={t('Tools neu laden')} testID={`bot-source-reload-${source.name}`}><Icon as={RefreshCw} size={14} tone="muted-foreground" /></Button> : undefined}
      >
        {!source.tools && (
          <>
            <Text className={cn('text-muted-foreground', small)}>{t('Hermes hat noch keine Toolliste dieses Servers. Agentbox UI kann den Server einmal starten und seine Tools abfragen; freigegeben wird dabei nichts.')}</Text>
            <View className="flex-row gap-2">
              <Button size="sm" onPress={onLoad} disabled={busy} testID={`bot-source-load-${source.name}`}><Text>{busy ? t('Lädt …') : t('Tools laden')}</Text></Button>
              {edit && <Button size="sm" variant="ghost" onPress={onCancel} testID={`bot-source-cancel-${source.name}`}><Text>{t('Abbrechen')}</Text></Button>}
            </View>
          </>
        )}
        {!!source.tools && (
          <>
            {!!none && <Text className={cn('text-muted-foreground', small)} testID={`bot-source-none-${source.name}`}>{t(none)}{'. '}{t('Diese Quelle kann nicht freigegeben werden.')}</Text>}
            {read.map((x) => (
              <View key={x.name} className="flex-row items-center gap-2" testID={`bot-source-tool-${source.name}-${x.name}`}>
                {edit
                  ? <Checkbox checked={picked.has(x.name)} onCheckedChange={(v) => toggle(x.name, v)} accessibilityLabel={x.name} testID={`bot-source-pick-${source.name}-${x.name}`} />
                  : <Icon as={source.level === 'read' && !granted.has(x.name) ? Minus : Check} size={14} tone={source.level === 'read' && !granted.has(x.name) ? 'muted-foreground' : 'success'} />}
                <ToolName name={x.name} reason={x.reason} muted={!edit && source.level === 'read' && !granted.has(x.name)} />
              </View>
            ))}
            {!!out.length && (
              <View className="gap-1 pt-1" testID={`bot-source-excluded-${source.name}`}>
                <Text className="text-xs font-medium text-muted-foreground">{t('Nie freigegeben ({n})', { n: out.length })}</Text>
                {out.map((x) => (
                  <View key={x.name} className="flex-row items-center gap-2">
                    <Icon as={X} size={14} tone="muted-foreground" />
                    <ToolName name={x.name} reason={x.reason} muted />
                  </View>
                ))}
              </View>
            )}
            <Text className="text-xs text-muted-foreground">{source.toolsFrom === 'cache' ? t('Toolliste aus dem Cache von Hermes{at}', { at: source.toolsAt ? ` · ${relTime(Date.parse(source.toolsAt) / 1000)}` : '' }) : t('Toolliste gerade abgefragt')}</Text>
            {edit && (
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" onPress={() => onConfirm([...picked])} disabled={busy || !picked.size} testID={`bot-source-confirm-${source.name}`}><Text>{t('Freigeben ({n} Tools)', { n: picked.size })}</Text></Button>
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
  const [view, setView] = useState<BotSourcesView | null>(null)
  const [error, setError] = useState('')
  // The server whose tool list is open, and whether it is the confirmation (checkboxes) or just the list.
  const [open, setOpen] = useState<{ name: string; edit: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => { loadBotSources().then(setView).catch((e) => setError(String(e?.message || e))) }, [])
  const run = (n: string, p: Promise<BotSourcesView>, close = false) => {
    setBusy(n); setError('')
    return p.then((v) => { setView((old) => ({ ...old, ...v })); if (close) setOpen(null) }).catch((e) => setError(String(e?.message || e))).finally(() => setBusy(null))
  }
  const sources = view?.sources || []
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
      {sources.map((s) => {
        const readN = s.tools?.filter((x) => x.read).length
        const none = noReadReason(s)
        const desc = s.level === 'read'
          ? t('Nur lesen: {n} Tools', { n: s.granted.length })
          : [t('Aus'), none ? t(none) : s.tools ? t('{r} von {n} Tools wären lesend', { r: readN ?? 0, n: s.tools.length }) : t('Tools noch nicht geladen'), !s.enabledForUser ? t('in deinem Profil aus') : ''].filter(Boolean).join(' · ')
        const shown = open?.name === s.name ? open : null
        return (
          <View key={s.name} testID={`bot-source-${s.name}`}>
            <SettingRow
              label={(
                <Pressable onPress={() => setOpen(shown ? null : { name: s.name, edit: false })} accessibilityRole="button" accessibilityLabel={t('Tools von {name} ansehen', { name: s.name })} className="flex-row items-center gap-1.5" testID={`bot-source-open-${s.name}`}>
                  <Icon as={ChevronRight} size={14} tone="muted-foreground" style={{ transform: [{ rotate: shown ? '90deg' : '0deg' }] }} />
                  <Text className={cn('font-mono font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{s.name}</Text>
                  {s.level === 'read' && <Badge variant="success" size="sm"><Text>{t('Nur lesen')}</Text></Badge>}
                </Pressable>
              )}
              description={desc}
              stack
            >
              <View className={cn('flex-row items-center gap-2', !D && 'justify-between')}>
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
                onCancel={() => setOpen(s.level === 'read' ? { name: s.name, edit: false } : null)} />
            )}
          </View>
        )
      })}
    </SettingsGroup>
  )
}
