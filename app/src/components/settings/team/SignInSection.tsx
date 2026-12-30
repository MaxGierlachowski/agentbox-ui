// Settings → Team → Signing in from anywhere, on a self-hosted box: the owner's domain that leads to the box, whether
// it does, how to set that up, and the key of the sign in service for a box nobody can reach from outside.
import { useState } from 'react'
import { Linking, View } from 'react-native'
import { CircleCheck, Copy, TriangleAlert } from 'lucide-react-native'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Segmented } from '@/components/ui/segmented'
import { Spinner } from '@/components/ui/spinner'
import { boxPost, errorText, tryBox, useBox } from '@/lib/box-api'
import { copyText } from '@/lib/clipboard'
import { confirm } from '@/lib/confirm'
import { deviceDate } from '@/lib/devices'
import { t } from '@/lib/i18n'
import type { Door, DoorResult, ServiceKey } from '@/lib/team'
import { SettingRow, SettingsGroup } from '../parts'
import { RelayGroup } from '../RelayGroup'
import { Waiting } from '../work/SetupWidget'
import { cleanDomain, GUIDES, guideConfig, isDomain, type Guide } from './door-guide'

const SERVICE_GUIDE = 'https://github.com/MaxGierlachowski/agentbox/blob/main/docs/sign-in-service.md'

const RESULT: Record<DoorResult, { title: string; hint: string }> = {
  ok: { title: 'Alles bereit', hint: 'Gib in der App {domain} als Server ein und melde dich mit Mail und Passwort an.' },
  name: { title: 'Die Domain führt noch nirgendwohin', hint: 'Trag {domain} bei deinem Anbieter ein. Bis das überall ankommt, können ein paar Minuten vergehen.' },
  unreachable: { title: 'Unter der Adresse antwortet niemand', hint: 'Prüfe, ob dein Proxy oder Tunnel läuft und Port 443 von außen erreichbar ist.' },
  certificate: { title: 'Das Zertifikat ist nicht gültig', hint: 'Dein Proxy braucht ein gültiges Zertifikat für {domain}.' },
  other: { title: 'Dort antwortet etwas anderes', hint: 'Prüfe, ob dein Proxy {domain} zu dieser Box schickt und den Namen der Domain mitgibt.' },
}

function DomainGroup({ door, onSaved }: { door: Door; onSaved: (door: Door) => void }) {
  const [text, setText] = useState(door.domain ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<DoorResult | null>(null)
  const domain = cleanDomain(text)
  const changed = domain !== (door.domain ?? '')
  const save = async (next: string | null) => {
    setBusy(true); setError(''); setResult(null)
    try {
      onSaved(await boxPost<Door>('signin/saveDoor', { domain: next }))
      setText(next ?? '')
      if (next) setResult((await boxPost<{ result: DoorResult }>('signin/checkDoor')).result)
    } catch (e) { setError(errorText(e)) }
    setBusy(false)
  }
  const submit = () => { if (isDomain(domain) && !busy) save(domain) }
  const remove = async () => {
    if (await confirm(t('Domain entfernen?'), t('Neue Geräte melden sich dann nur noch in deinem Netzwerk oder mit einem QR Code an. Angemeldete Geräte bleiben verbunden.'), t('Entfernen'))) await save(null)
  }
  return (
    <SettingsGroup title={t('Deine Domain')} description={t('Mit einer eigenen Domain meldest du dich überall mit Mail und Passwort an. Angemeldete Geräte brauchen sie nicht mehr.')} testID="door">
      <View className="gap-3 p-4">
        <View className="flex-row items-center gap-2">
          <Input value={text} onChangeText={(v) => { setText(v); setResult(null); setError('') }} onSubmitEditing={submit} autoCapitalize="none" autoCorrect={false} autoComplete="off" inputMode="url" placeholder="box.example.com" accessibilityLabel={t('Domain')} className="min-w-0 flex-1" testID="door-domain" />
          <Button onPress={submit} disabled={busy || !isDomain(domain)} testID="door-check">{busy && <Spinner />}<Text>{changed ? t('Speichern und prüfen') : t('Prüfen')}</Text></Button>
        </View>
        {!!error && <Text className="text-sm text-destructive" accessibilityRole="alert">{error}</Text>}
        {result && (
          <Notice tone={result === 'ok' ? 'success' : 'warning'} icon={result === 'ok' ? CircleCheck : TriangleAlert} title={t(RESULT[result].title)} testID={`door-${result}`}>
            <Text className="text-sm">{t(RESULT[result].hint, { domain })}</Text>
          </Notice>
        )}
        {door.domain && <Button variant="ghost" size="sm" className="self-start" onPress={remove} disabled={busy} testID="door-remove"><Text className="text-destructive">{t('Domain entfernen')}</Text></Button>}
      </View>
    </SettingsGroup>
  )
}

/** What to enter at the proxy or tunnel, with the domain and address of this box filled in. */
function GuideGroup({ door }: { door: Door }) {
  const [guide, setGuide] = useState<Guide>('caddy')
  const domain = door.domain ?? 'box.example.com'
  const config = guideConfig(guide, domain, door.targets)
  return (
    <SettingsGroup title={t('So führt die Domain zu deiner Box')} description={t('Die Box öffnet dafür keinen Port. Von außen erreichbar ist nur die Anmeldung.')} testID="door-guide">
      <View className="gap-3 p-4">
        <View className="self-start"><Segmented fit value={guide} options={GUIDES.map((g) => ({ id: g.id, label: g.label, testID: `guide-${g.id}` }))} onChange={setGuide} /></View>
        {guide === 'cloudflare' ? (
          <View className="gap-1.5">
            <Text className="text-sm">{t('1. Lass den Tunnel auf dieser Box laufen und öffne ihn im Cloudflare Dashboard unter Networking, Tunnels.')}</Text>
            <Text className="text-sm">{t('2. Füge unter Routes eine „Published application“ mit {domain} hinzu.', { domain })}</Text>
            <Text className="text-sm">{t('3. Trag als Service URL diese Adresse ein:')}</Text>
          </View>
        ) : <Text className="text-sm">{t('Trag das auf dem Server ein, auf dem {name} läuft:', { name: GUIDES.find((g) => g.id === guide)!.label })}</Text>}
        <Text className="rounded-md bg-muted px-3 py-2 font-mono text-xs leading-5" selectable testID="guide-config">{config}</Text>
        <Button variant="outline" size="sm" className="self-start" onPress={() => copyText(config)} testID="guide-copy"><Icon as={Copy} size={16} /><Text>{t('Kopieren')}</Text></Button>
      </View>
    </SettingsGroup>
  )
}

function KeyLine({ label, value }: { label: string; value: string }) {
  return (
    <View className="gap-1">
      <Text className="text-xs font-medium text-muted-foreground">{label}</Text>
      <Text className="rounded-md bg-muted px-3 py-2 font-mono text-xs" selectable>{value}</Text>
    </View>
  )
}

/** The settings of the service, ready for the .env file of its guide. */
const serviceEnv = ({ key, endpointId, relay }: ServiceKey) => [
  `BOX_ID=${endpointId}`, `BOX_KEY=${key}`,
  ...(relay ? [`RELAY_URL=${relay.url}`] : []),
  ...(relay?.token ? [`RELAY_TOKEN=${relay.token}`] : []),
].join('\n')

function ServiceGroup({ door, onSaved, reload }: { door: Door; onSaved: (door: Door) => void; reload: () => void }) {
  const [made, setMade] = useState<ServiceKey | null>(null)
  const make = async () => {
    if (door.key && !await confirm(t('Neuen Schlüssel erstellen?'), t('Der bisherige geht dann nicht mehr. Trag den neuen im Dienst ein.'), t('Erstellen'))) return
    const key = await tryBox(boxPost<ServiceKey>('signin/makeKey'))
    if (key) { setMade(key); reload() }
  }
  const remove = async () => {
    if (!await confirm(t('Schlüssel entfernen?'), t('Über den Dienst kann sich dann niemand mehr anmelden.'), t('Entfernen'))) return
    const next = await tryBox(boxPost<Door>('signin/removeKey'))
    if (next) onSaved(next)
  }
  return (
    <>
      <SettingsGroup title={t('Wenn deine Box von außen nicht erreichbar ist')} testID="door-service">
        <SettingRow label={t('Schlüssel für den Anmeldedienst')} description={door.key ? t('Erstellt am {date}', { date: deviceDate(Date.parse(door.key.createdAt)) }) : t('Der Dienst läuft auf einem anderen Server von dir und reicht nur die Anmeldung weiter.')} stack>
          <View className="flex-row gap-2">
            {door.key && <Button size="sm" variant="ghost" onPress={remove} testID="key-remove"><Text className="text-destructive">{t('Entfernen')}</Text></Button>}
            <Button size="sm" variant="outline" onPress={make} testID="key-make"><Text>{door.key ? t('Neuer Schlüssel') : t('Erstellen')}</Text></Button>
          </View>
        </SettingRow>
        <View className="px-4 pb-4">
          <Text className="text-sm text-muted-foreground underline" role="link" onPress={() => Linking.openURL(SERVICE_GUIDE)} testID="service-guide">{t('So richtest du den Dienst ein')}</Text>
        </View>
      </SettingsGroup>
      <DeviceDialog open={!!made} onClose={() => setMade(null)} title={t('Schlüssel für den Anmeldedienst')} testID="key-dialog">
        <Text className="text-sm">{t('Du siehst den Schlüssel nur jetzt. Trag diese Angaben im Dienst ein.')}</Text>
        {made && (
          <>
            <KeyLine label={t('Schlüssel')} value={made.key} />
            <KeyLine label={t('Kennung der Box')} value={made.endpointId} />
            {made.relay && <KeyLine label="Relay" value={made.relay.url} />}
            {made.relay?.token && <KeyLine label={t('Zugangsschlüssel des Relays')} value={made.relay.token} />}
            <Button className="self-start" onPress={() => copyText(serviceEnv(made))} testID="key-copy"><Icon as={Copy} size={16} tone="primary-foreground" /><Text>{t('Für die Datei .env kopieren')}</Text></Button>
          </>
        )}
      </DeviceDialog>
    </>
  )
}

export function SignInSection() {
  const door = useBox<Door>('signin/door')
  if (!door.data) return <Waiting error={door.error} reload={door.reload} />
  return (
    <>
      <DomainGroup door={door.data} onSaved={door.setData} />
      <GuideGroup door={door.data} />
      <ServiceGroup door={door.data} onSaved={door.setData} reload={door.reload} />
      <RelayGroup />
    </>
  )
}
