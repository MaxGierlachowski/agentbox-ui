// Settings: the relay a self hosted box is reached through from outside (agentbox: relay/* of the box API). A box of
// Agentbox Cloud shows its relay, there is nothing to set.
import { useState } from 'react'
import { Linking, View } from 'react-native'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, useBox, type RelayCheck, type RelaySettings } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { useCan } from '@/lib/me'
import { noteRelay, toast } from '@/lib/store'
import { SettingRow, SettingsGroup } from './parts'

const GUIDE = 'https://github.com/MaxGierlachowski/agentbox/blob/main/docs/own-relay.md'
const RESULT: Record<RelayCheck, string> = {
  ok: 'Das Relay funktioniert.',
  unreachable: 'Unter dieser Adresse antwortet kein Relay. Prüfe die Adresse und ob der Server läuft.',
  refused: 'Das Relay antwortet, lässt deine Agentbox aber nicht hinein. Prüfe den Zugangsschlüssel.',
}

const MANAGED: Record<RelaySettings['state'], string> = {
  connected: 'Verbunden. Du musst nichts tun.',
  connecting: 'Verbindet sich …',
  away: 'Gerade nicht erreichbar. Bis es wieder geht, läuft alles über das öffentliche Relay.',
}

function status({ url, state }: RelaySettings) {
  if (!url) return t('Voreingestellt, du musst nichts tun.')
  const host = url.replace('https://', '')
  if (state === 'away') return t('{host} ist gerade nicht erreichbar. Bis es wieder geht, läuft alles über das öffentliche Relay.', { host })
  return t(state === 'connected' ? 'Verbunden mit {host}' : 'Verbindet sich mit {host}', { host })
}

export function RelayGroup() {
  const allowed = useCan('box.manage')
  const { data, reload } = useBox<RelaySettings>(allowed ? 'relay/settings' : null, undefined, 15_000)
  const [editing, setEditing] = useState(false)
  if (!data) return null
  const close = () => { setEditing(false); reload() }
  return (
    <SettingsGroup title={t('Verbindung von unterwegs')} description={t('Deine Geräte finden deine Agentbox über ein Relay. Es leitet nur verschlüsselte Daten weiter und kann nichts davon lesen.')} testID="relay-group">
      {data.managed ? <SettingRow label={t('Relay von Agentbox')} description={t(MANAGED[data.state])} testID="relay-status" /> : (
        <SettingRow label={data.url ? t('Eigenes Relay') : t('Öffentliches Relay')} description={status(data)} testID="relay-status">
          {!editing && <Button variant="outline" size="sm" onPress={() => setEditing(true)} testID="relay-edit"><Text>{data.url ? t('Ändern') : t('Eigenes eintragen')}</Text></Button>}
        </SettingRow>
      )}
      {editing && <RelayForm saved={data} onDone={close} />}
    </SettingsGroup>
  )
}

function RelayForm({ saved, onDone }: { saved: RelaySettings; onDone: () => void }) {
  const [url, setUrl] = useState(saved.url ?? '')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const relay = { url, ...(token && { token }) }

  const send = async (route: 'relay/check' | 'relay/save', input: object) => {
    setBusy(true)
    setNote(t('Prüfe …'))
    try {
      const { result } = await boxPost<{ result: RelayCheck }>(route, input)
      setNote(t(RESULT[result]))
      return result === 'ok'
    } catch (e) {
      setNote(errorText(e))
      return false
    } finally { setBusy(false) }
  }
  const save = async (next: typeof relay | null) => {
    if (!await send('relay/save', { relay: next })) return
    await noteRelay() // while the box is still where it was
    toast(t('Gespeichert. Die Verbindung wechselt gleich kurz.'), 'success')
    onDone()
  }

  return (
    <View className="gap-3 p-4" testID="relay-form">
      <View className="gap-1.5">
        <Text className="text-sm font-medium">{t('Adresse')}</Text>
        <Input value={url} onChangeText={setUrl} placeholder="https://relay.example.com" autoCapitalize="none" autoCorrect={false} inputMode="url" accessibilityLabel={t('Adresse')} testID="relay-url" />
      </View>
      <View className="gap-1.5">
        <Text className="text-sm font-medium">{t('Zugangsschlüssel')}</Text>
        <Input value={token} onChangeText={setToken} placeholder={saved.hasToken ? t('Gespeichert. Leer lassen, um ihn zu behalten.') : t('Nur wenn dein Relay einen verlangt')} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('Zugangsschlüssel')} testID="relay-token" />
      </View>
      {!!token && <Text className="text-sm text-muted-foreground" testID="relay-token-hint">{t('Andere Geräte koppelst du danach einmal neu, damit sie den Schlüssel bekommen.')}</Text>}
      {!!note && <Text className="text-sm text-muted-foreground" accessibilityLiveRegion="polite" testID="relay-note">{note}</Text>}
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" disabled={busy || !url.trim()} onPress={() => save(relay)} testID="relay-save"><Text>{t('Speichern')}</Text></Button>
        <Button variant="outline" size="sm" disabled={busy || !url.trim()} onPress={() => send('relay/check', relay)} testID="relay-check"><Text>{t('Verbindung prüfen')}</Text></Button>
        {!!saved.url && <Button variant="outline" size="sm" disabled={busy} onPress={() => save(null)} testID="relay-reset"><Text>{t('Öffentliches verwenden')}</Text></Button>}
        <Button variant="ghost" size="sm" disabled={busy} onPress={onDone} testID="relay-cancel"><Text>{t('Abbrechen')}</Text></Button>
      </View>
      <Text className="text-sm text-muted-foreground underline" role="link" onPress={() => Linking.openURL(GUIDE)} testID="relay-guide">{t('So richtest du ein eigenes Relay ein')}</Text>
    </View>
  )
}
