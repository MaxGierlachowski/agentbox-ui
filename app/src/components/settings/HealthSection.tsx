// Settings → Health on a box: whether everything works, in plain words; what a helper needs is one tap away.
import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { ChevronRight, CircleCheck, TriangleAlert } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Spinner } from '@/components/ui/spinner'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { getBackend } from '@/lib/connection'
import { showSettings } from '@/lib/nav'
import { fullDate, relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { InfoRow, SettingRow, SettingsGroup } from './parts'

type Level = 'ok' | 'warn' | 'fail'
type Check = { id: string; level: Level; message: string }
type Info = { version: string; hostname: string; startedAt: string; lanUrl: string | null; certFingerprint: string | null }
type RunStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled'
type Run = { id: string; title: string; status: RunStatus; startedAt: string }

const CHECK: Record<string, string> = {
  'service.config': 'Die Box selbst',
  'service.caddy': 'Zugang im Browser',
  'service.iroh': 'Verbindung zu deinen Geräten',
  'service.hermes': 'Ace',
  'service.hermes-ui': 'Diese App',
  'service.paseo': 'Helfer für Code',
  'service.kasmvnc': 'Browser zum Zuschauen',
  'service.chrome': 'Browser der Box',
  'network.exposure': 'Schutz nach außen',
}
const LEVEL: Record<Level, { text: string; variant: BadgeVariant }> = {
  ok: { text: 'Alles gut', variant: 'success' },
  warn: { text: 'Antwortet nicht', variant: 'warning' },
  fail: { text: 'Problem', variant: 'danger' },
}
const RUN: Record<RunStatus, { text: string; variant: BadgeVariant }> = {
  pending: { text: 'Wartet', variant: 'muted' },
  running: { text: 'Läuft', variant: 'info' },
  succeeded: { text: 'Fertig', variant: 'success' },
  failed: { text: 'Fehlgeschlagen', variant: 'danger' },
  cancelled: { text: 'Abgebrochen', variant: 'muted' },
}

/** A row that opens to its details. */
function OpenRow({ label, note, badge, children, testID }: { label: string; note?: string; badge?: { text: string; variant: BadgeVariant }; children: ReactNode; testID: string }) {
  const [open, setOpen] = useState(false)
  return (
    <View testID={testID}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" aria-expanded={open} className={cn('flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50', D ? 'min-h-12' : 'min-h-14')}>
        <Icon as={ChevronRight} size={14} tone="muted-foreground" style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
        <View className="min-w-0 flex-1">
          <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{label}</Text>
          {!!note && <Text className="text-xs text-muted-foreground">{note}</Text>}
        </View>
        {badge && <Badge variant={badge.variant} size="sm"><Text>{t(badge.text)}</Text></Badge>}
      </Pressable>
      {open && <View className="gap-3 px-4 pb-3 pl-11">{children}</View>}
    </View>
  )
}

const Detail = ({ children }: { children: string }) => <Text selectable className="font-mono text-xs text-muted-foreground">{children}</Text>

function Checks() {
  const box = useBox<{ checks: Check[] }>('system/doctor')
  const [busy, setBusy] = useState(false)
  const again = async () => { setBusy(true); await box.reload(); setBusy(false) }
  const checks = box.data?.checks
  const bad = checks?.filter((c) => c.level !== 'ok').length
  const button = <Button size="sm" variant="ghost" onPress={again} disabled={busy} testID="health-again">{busy && <Spinner />}<Text>{t('Erneut prüfen')}</Text></Button>
  if (box.error) return <Notice tone="warning" icon={TriangleAlert} title={t('Deine Agentbox konnte sich gerade nicht prüfen.')} right={button} testID="health-summary" />
  if (!checks) return <Text className="text-sm text-muted-foreground">{t('Prüft …')}</Text>
  return (
    <>
      <Notice tone={bad ? 'warning' : 'success'} icon={bad ? TriangleAlert : CircleCheck} title={bad ? t('Etwas braucht Aufmerksamkeit.') : t('Alles läuft.')} right={button} testID="health-summary">
        {!!bad && <Text className="text-xs text-muted-foreground">{t('Meist hilft es, ein paar Minuten zu warten oder die Box neu zu starten.')}</Text>}
      </Notice>
      <SettingsGroup title={t('Geprüft')} testID="health-checks">
        {checks.filter((c) => CHECK[c.id] || c.level !== 'ok').map((c) => (
          <OpenRow key={c.id} label={t(CHECK[c.id] || 'Weitere Prüfung')} badge={LEVEL[c.level]} testID={`health-${c.id}`}><Detail>{c.message}</Detail></OpenRow>
        ))}
      </SettingsGroup>
    </>
  )
}

function BoxInfo() {
  const { data } = useBox<Info>('system/info')
  if (!data) return null
  return (
    <SettingsGroup title={t('Diese Box')} testID="health-box">
      <InfoRow label={t('Name')} value={data.hostname} />
      <InfoRow label={t('Version')} value={data.version} />
      <InfoRow label={t('Läuft seit')} value={fullDate(data.startedAt)} />
      {!!data.lanUrl && <InfoRow label={t('Adresse zu Hause')} value={data.lanUrl} mono />}
      {!!data.certFingerprint && (
        <OpenRow label={t('Fingerabdruck des Zertifikats')} note={t('Damit prüfst du, dass dein Browser wirklich mit deiner Box spricht')} testID="health-fingerprint"><Detail>{data.certFingerprint}</Detail></OpenRow>
      )}
    </SettingsGroup>
  )
}

/** The output of a run that is over: the box answers with server sent events and closes. */
async function runLog(id: string) {
  const res = await getBackend()!.fetch('/api/box/runs/events', { method: 'POST', json: { json: { id } } })
  if (!res.ok) { res.cancel(); throw new Error(`HTTP ${res.status}`) }
  const lines = (await res.text()).split('\n').filter((l) => l.startsWith('data: {'))
  const events = lines.map((l) => (JSON.parse(l.slice(6)) as { json?: { type: string; data?: string } }).json)
  return events.map((e) => (e?.type === 'provider.log' ? e.data : '')).join('').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trim()
}

function RunDetails({ run, onChanged }: { run: Run; onChanged: () => void }) {
  const [log, setLog] = useState<string | null>(null)
  const over = run.status !== 'running' && run.status !== 'pending'
  useEffect(() => { if (over) runLog(run.id).then((text) => setLog(text || t('Keine Details.')), () => setLog(t('Die Details konnten nicht geladen werden.'))) }, [over, run.id])
  if (!over) return <Button size="sm" variant="outline" className="self-start" onPress={async () => { await tryBox(boxPost('runs/cancel', { id: run.id })); onChanged() }} testID="run-cancel"><Text>{t('Abbrechen')}</Text></Button>
  return <ScrollView className="max-h-72" nestedScrollEnabled><Detail>{log ?? t('Lädt …')}</Detail></ScrollView>
}

function Activity() {
  const { data, reload } = useBox<Run[]>('runs/list')
  const active = data?.some((r) => r.status === 'running' || r.status === 'pending')
  useEffect(() => {
    if (!active) return
    const id = setInterval(reload, 5000)
    return () => clearInterval(id)
  }, [active, reload])
  if (!data) return null
  return (
    <SettingsGroup title={t('Zuletzt passiert')} description={t('Was auf deiner Box installiert, geladen und geprüft wurde')} testID="health-activity">
      {data.length
        ? data.slice(0, 20).map((run) => <OpenRow key={run.id} label={run.title || t('Prüfung')} note={relTime(Date.parse(run.startedAt) / 1000)} badge={RUN[run.status]} testID={`run-${run.id}`}><RunDetails run={run} onChanged={reload} /></OpenRow>)
        : <Text className="p-4 text-sm text-muted-foreground">{t('Noch nichts.')}</Text>}
    </SettingsGroup>
  )
}

export function HealthSection() {
  const { old } = useBox('system/info')
  if (old) {
    return (
      <SettingsGroup>
        <SettingRow label={t('Deine Agentbox braucht dafür ein Update')} testID="health-old">
          <Button size="sm" variant="outline" onPress={() => showSettings('about')}><Text>{t('Zum Update')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
    )
  }
  return <><Checks /><BoxInfo /><Activity /></>
}
