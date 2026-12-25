// Settings → About on a box installed by agentbox: its version and, when a newer agentbox release is out,
// a button that updates the box. agentbox answers through its Caddy (/hermes/api/box/update → agentbox's
// system.update, oRPC encoding {json: …}). The update restarts every service, this backend too, so the
// connection drops for a while; the state is asked again every few seconds until the run is over.
// A box from before this feature answers 404: then the command to run on the box, as in BackendVersionHint.
import { useCallback, useEffect, useState } from 'react'
import { UPDATE_COMMAND } from '@shared/backend-version'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { api, ApiError } from '@/lib/connection'
import { copyText } from '@/lib/clipboard'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import { toast, useStore } from '@/lib/store'
import { InfoRow, SettingRow, SettingsGroup } from './parts'

type BoxUpdate = { current: string; latest: string | null; available: boolean; running: boolean; failed: boolean; auto?: boolean }

const POLL_MS = 5000

export function BoxUpdateGroup() {
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const [state, setState] = useState<BoxUpdate | 'old' | null>(null)
  const [started, setStarted] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await api<{ json: BoxUpdate }>('/api/box/update')
      setState(r.json)
      if (!r.json.running) setStarted(false)
    } catch (e) {
      // While the box restarts the request fails: keep the last state and ask again.
      if (e instanceof ApiError && e.status === 404) setState('old')
    }
  }, [])

  useEffect(() => { if (onBox) load() }, [onBox, load])
  const running = started || (state !== 'old' && !!state?.running)
  useEffect(() => {
    if (!running) return
    const id = setInterval(load, POLL_MS)
    return () => clearInterval(id)
  }, [running, load])

  if (!onBox || !state) return null

  if (state === 'old') {
    const command = UPDATE_COMMAND.agentbox!
    return (
      <SettingsGroup title="Box">
        <SettingRow stack label={t('Box updaten')} description={t('Diese Box kann sich noch nicht selbst updaten. Einmal auf der Box ausführen, danach geht es hier:')}>
          <Text selectable className="font-mono text-xs leading-4" testID="box-update-command">{command}</Text>
          <Button size="sm" variant="outline" className="mt-2 self-start" onPress={() => copyText(command)}><Text>{t('Befehl kopieren')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
    )
  }

  async function start(version: string) {
    const ok = await confirm(t('Box auf {v} updaten?', { v: version }), t('Alle Dienste starten dabei neu, laufende Agents werden unterbrochen. Die App ist ein paar Minuten nicht erreichbar.'), t('Updaten'))
    if (!ok) return
    setError('')
    try {
      await api('/api/box/update/start', { method: 'POST', json: { json: { version } } })
      setStarted(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function setAuto(on: boolean) {
    const show = (auto: boolean) => setState((s) => (s && s !== 'old' ? { ...s, auto } : s))
    show(on)
    try {
      await api('/api/box/update/auto', { method: 'POST', json: { json: { on } } })
    } catch (e) {
      show(!on)
      toast(e instanceof Error ? e.message : String(e), 'error')
    }
  }

  const status = running ? t('Update läuft, die App verbindet sich danach neu …')
    : state.failed ? t('Das letzte Update ist fehlgeschlagen (journalctl -u agentbox-update auf der Box).')
    : state.available ? t('Version {v} ist verfügbar.', { v: state.latest! })
    : state.latest ? t('Aktuell') : t('Konnte nicht prüfen, ob es ein Update gibt.')

  return (
    <SettingsGroup title="Box">
      <InfoRow label={t('Version')} value={state.current} />
      <SettingRow label={t('Box updaten')} description={error || status} testID="box-update">
        {state.available && !running && (
          <Button size="sm" testID="box-update-start" onPress={() => start(state.latest!)}><Text>{t('Jetzt updaten')}</Text></Button>
        )}
      </SettingRow>
      {/* A box from before rc.13 sends no `auto`. */}
      {state.auto !== undefined && (
        <SettingRow label={t('Automatisch updaten')} description={t('Neue Versionen installieren sich nachts zwischen 3 und 5 Uhr, wenn gerade nichts arbeitet.')}>
          <Switch value={state.auto} onValueChange={setAuto} testID="box-update-auto" />
        </SettingRow>
      )}
    </SettingsGroup>
  )
}
