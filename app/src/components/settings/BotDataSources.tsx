// Settings → Mat → Datenquellen (ADR 0035): the MCP servers of your profile Mat may read, to decide better. Per
// server off (default) or read-only, never more: "Nur lesen" first shows which tools that grants (the read tools,
// each can be unticked) and which stay out and why; only the confirmation saves. Taking a source away saves at once.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Database, RefreshCw } from 'lucide-react-native'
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

/** The confirmation under a server: the read tools it would grant (tickable) and what stays out. */
function Review({ source, busy, onLoad, onConfirm, onCancel }: { source: BotDataSource; busy: boolean; onLoad: () => void; onConfirm: (tools: string[]) => void; onCancel: () => void }) {
  const read = (source.tools || []).filter((x) => x.read)
  const out = (source.tools || []).filter((x) => !x.read)
  const [picked, setPicked] = useState<Set<string>>(() => new Set(source.level === 'read' ? source.granted : read.map((x) => x.name)))
  useEffect(() => { if (source.level !== 'read') setPicked(new Set(read.map((x) => x.name))) }, [source.toolsAt, source.tools?.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (n: string, v: boolean) => setPicked((s) => { const x = new Set(s); if (v) x.add(n); else x.delete(n); return x })
  const small = D ? 'text-xs' : 'text-sm'
  return (
    <View className="mx-4 mb-3" testID={`bot-source-review-${source.name}`}>
      <Notice
        icon={Database}
        title={source.tools ? t('{name} darf diese Tools nutzen, nur lesend', { name: source.name }) : t('Die Tools von {name} sind noch nicht bekannt', { name: source.name })}
        right={source.tools ? <Button variant="ghost" size="icon" onPress={onLoad} disabled={busy} accessibilityLabel={t('Tools neu laden')} testID={`bot-source-reload-${source.name}`}><Icon as={RefreshCw} size={14} tone="muted-foreground" /></Button> : undefined}
      >
        {!source.tools && (
          <>
            <Text className={cn('text-muted-foreground', small)}>{t('Agentbox UI startet den Server einmal und fragt seine Tools ab. Danach entscheidest du.')}</Text>
            <View className="flex-row gap-2">
              <Button size="sm" onPress={onLoad} disabled={busy} testID={`bot-source-load-${source.name}`}><Text>{busy ? t('Lädt …') : t('Tools laden')}</Text></Button>
              <Button size="sm" variant="ghost" onPress={onCancel} testID={`bot-source-cancel-${source.name}`}><Text>{t('Abbrechen')}</Text></Button>
            </View>
          </>
        )}
        {!!source.tools && (
          <>
            {!read.length && <Text className={cn('text-muted-foreground', small)}>{t('Keins seiner Tools ist erkennbar nur lesend. Diese Quelle kann nicht freigegeben werden.')}</Text>}
            {read.map((x) => (
              <View key={x.name} className="flex-row items-center gap-2" testID={`bot-source-tool-${source.name}-${x.name}`}>
                <Checkbox checked={picked.has(x.name)} onCheckedChange={(v) => toggle(x.name, v)} accessibilityLabel={x.name} testID={`bot-source-pick-${source.name}-${x.name}`} />
                <Text className={cn('min-w-0 flex-1 font-mono', small)} numberOfLines={1}>{x.name}</Text>
                <Text className="shrink-0 text-xs text-muted-foreground" numberOfLines={1}>{t(REASON[x.reason] || x.reason)}</Text>
              </View>
            ))}
            {!!out.length && (
              <View className="gap-1 pt-1" testID={`bot-source-excluded-${source.name}`}>
                <Text className="text-xs font-medium text-muted-foreground">{t('Nicht freigegeben ({n})', { n: out.length })}</Text>
                {out.map((x) => (
                  <View key={x.name} className="flex-row items-center gap-2">
                    <Text className={cn('min-w-0 flex-1 font-mono text-muted-foreground line-through', small)} numberOfLines={1}>{x.name}</Text>
                    <Text className="shrink-0 text-xs text-muted-foreground" numberOfLines={1}>{t(REASON[x.reason] || x.reason)}</Text>
                  </View>
                ))}
              </View>
            )}
            <Text className="text-xs text-muted-foreground">{source.toolsFrom === 'cache' ? t('Toolliste aus dem Cache von Hermes{at}', { at: source.toolsAt ? ` · ${relTime(Date.parse(source.toolsAt) / 1000)}` : '' }) : t('Toolliste gerade abgefragt')}</Text>
            <View className="flex-row flex-wrap gap-2">
              <Button size="sm" onPress={() => onConfirm([...picked])} disabled={busy || !picked.size} testID={`bot-source-confirm-${source.name}`}><Text>{t('Freigeben ({n} Tools)', { n: picked.size })}</Text></Button>
              <Button size="sm" variant="ghost" onPress={onCancel} testID={`bot-source-cancel-${source.name}`}><Text>{t('Abbrechen')}</Text></Button>
            </View>
          </>
        )}
      </Notice>
    </View>
  )
}

export function BotDataSources({ name }: { name: string }) {
  const [view, setView] = useState<BotSourcesView | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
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
        const desc = s.level === 'read'
          ? t('Nur lesen: {n} Tools', { n: s.granted.length })
          : [t('Aus'), s.tools ? t('{r} von {n} Tools wären lesend', { r: readN ?? 0, n: s.tools.length }) : t('Tools noch nicht geladen'), !s.enabledForUser ? t('in deinem Profil aus') : ''].filter(Boolean).join(' · ')
        return (
          <View key={s.name} testID={`bot-source-${s.name}`}>
            <SettingRow
              label={(
                <View className="flex-row items-center gap-1.5">
                  <Text className={cn('font-mono font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{s.name}</Text>
                  {s.level === 'read' && <Badge variant="success" size="sm"><Text>{t('Nur lesen')}</Text></Badge>}
                </View>
              )}
              description={desc}
              stack
            >
              <View className={cn('flex-row items-center gap-2', !D && 'justify-between')}>
              {s.level === 'read' && open !== s.name ? <Button variant="ghost" size="sm" onPress={() => setOpen(s.name)} testID={`bot-source-edit-${s.name}`}><Text>{t('Tools')}</Text></Button> : !D ? <View /> : null}
              <Segmented fit
                value={open === s.name ? 'read' : s.level}
                onChange={(v) => { if (v === 'off') { setOpen(null); if (s.level === 'read') run(s.name, setBotSource(s.name, 'off')) } else setOpen(s.name) }}
                options={[{ id: 'off', label: t('Aus'), testID: `bot-source-off-${s.name}` }, { id: 'read', label: t('Nur lesen'), testID: `bot-source-read-${s.name}` }]}
              />
              </View>
            </SettingRow>
            {open === s.name && (
              <Review key={`${s.name}-${s.toolsAt}`} source={s} busy={busy === s.name}
                onLoad={() => run(s.name, probeBotSource(s.name))}
                onConfirm={(tools) => run(s.name, setBotSource(s.name, 'read', tools), true)}
                onCancel={() => setOpen(null)} />
            )}
          </View>
        )
      })}
    </SettingsGroup>
  )
}
