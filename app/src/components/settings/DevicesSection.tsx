// Settings → Devices (ADR 0048): the paired devices, live; pairing a new one, renaming and removing devices.
// Every paired device may do that (unless the backend says otherwise: `pairing` of GET /api/remote). An older
// backend without that field gets a read-only list; proxy mode links to the proxy's own device page.
import { useState } from 'react'
import { Linking, Platform, View } from 'react-native'
import { router } from 'expo-router'
import { Pencil, QrCode as QrIcon, ShieldAlert, Trash2, Users } from 'lucide-react-native'
import type { Device, RemoteInfo } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Spinner } from '@/components/ui/spinner'
import { EmptyBox } from '@/components/ui/empty'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { PairingView } from '@/components/devices/PairingView'
import { DEVICE_NAME_MAX, deviceDate, deviceError, expiryOf, pairingBlocker, removeDevice, removeOtherDevices, renameDevice, useDevices, viaLabel } from '@/lib/devices'
import { toast, unpair } from '@/lib/store'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'

type Confirm = { kind: 'remove'; device: Device; self: boolean } | { kind: 'others'; count: number; hasCurrent: boolean }

export function DevicesSection() {
  const { state, reload, setDevices } = useDevices()
  const [pairing, setPairing] = useState(false)
  const [renaming, setRenaming] = useState<Device | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  if (state.status === 'loading') return <View className="items-center py-10" testID="devices-loading"><Spinner /></View>
  if (state.status === 'error') {
    return (
      <Notice tone="danger" icon={ShieldAlert} title={t('Geräte konnten nicht geladen werden')} testID="devices-error">
        <Text className="text-sm">{state.error}</Text>
        <Button variant="outline" size="sm" className="self-start" onPress={reload}><Text>{t('Erneut versuchen')}</Text></Button>
      </Notice>
    )
  }
  const info = state.info
  if (info.remote?.auth === 'proxy') return <ProxyNotice url={info.remote.pairingUrl || null} />

  const manage = !!info.pairing?.manage
  const current = info.current ?? null
  const now = Date.now()
  const devices = [...info.devices].sort((a, b) => (a.id === current ? -1 : b.id === current ? 1 : b.lastSeen - a.lastSeen))
  const others = devices.filter((d) => d.id !== current)

  const onConfirmed = async (c: Confirm) => {
    if (c.kind === 'others') {
      const r = await removeOtherDevices()
      setDevices(r.devices)
      toast(r.removed.length === 1 ? t('Ein Gerät entfernt') : t('{n} Geräte entfernt', { n: r.removed.length }), 'success')
      return
    }
    const r = await removeDevice(c.device.id)
    if (r.self) {
      // This device is gone: forget the backend; the next account opens, or the pairing screen.
      await unpair()
      router.replace('/')
      return
    }
    setDevices(r.devices)
    toast(t('„{name}“ entfernt', { name: c.device.name }), 'success')
  }

  return (
    <>
      <PairGroup info={info} onPair={() => setPairing(true)} />
      <SettingsGroup
        title={t('Gekoppelte Geräte')}
        description={manage ? t('Jedes gekoppelte Gerät kann Geräte koppeln, umbenennen und entfernen. Wer ein Gerät nutzt, verlängert seinen Zugriff; nach 90 Tagen ohne Nutzung läuft es ab. Die Liste ist live.') : t('Dieses Backend zeigt die Geräte nur an. Aktualisiere es, um sie hier zu verwalten.')}
        testID="settings-devices"
      >
        {devices.length ? devices.map((d) => (
          <DeviceRow key={d.id} d={d} current={d.id === current} now={now} manage={manage} renews={manage} onRename={() => setRenaming(d)} onRemove={() => setConfirm({ kind: 'remove', device: d, self: d.id === current })} />
        )) : <EmptyBox className="m-3" testID="devices-empty">{t('Noch keine gekoppelten Geräte.')}</EmptyBox>}
      </SettingsGroup>
      {manage && others.length > 0 && (
        <SettingsGroup>
          <SettingRow
            label={t('Alle anderen Geräte entfernen')}
            description={current ? t('Nur dieses Gerät bleibt verbunden.') : t('Alle gekoppelten Geräte verlieren den Zugriff. Diese App bleibt über den Token verbunden.')}
          >
            <Button variant="destructive" size="sm" onPress={() => setConfirm({ kind: 'others', count: others.length, hasCurrent: !!current })} testID="devices-remove-others">
              <Text>{t('Entfernen')}</Text>
            </Button>
          </SettingRow>
        </SettingsGroup>
      )}
      <PairingView open={pairing} onClose={() => setPairing(false)} />
      <RenameDialog device={renaming} onClose={() => setRenaming(null)} onSaved={(list) => { setDevices(list); setRenaming(null) }} />
      <ConfirmDialog c={confirm} onClose={() => setConfirm(null)} onConfirm={onConfirmed} />
    </>
  )
}

/** "Pair a new device": the button, or why there is none right now. */
function PairGroup({ info, onPair }: { info: RemoteInfo; onPair: () => void }) {
  const p = info.pairing
  const blocker = pairingBlocker(info.remote)
  let description: string
  let button = false
  if (!p) description = t('Dieses Backend kann Geräte noch nicht aus der App koppeln. Aktualisiere es, oder koppele auf seinem Rechner mit agentbox-ui pair.')
  else if (!p.allowed) description = t('Das Backend erlaubt das Koppeln nur auf seinem eigenen Rechner (AGENTBOX_UI_PAIRING=host). Dort geht es mit agentbox-ui pair oder in der Desktop-App.')
  else if (blocker === 'off') description = t('Der Fernzugriff des Backends ist aus. Starte es mit --remote iroh (AGENTBOX_UI_REMOTE=iroh), dann kannst du hier Geräte koppeln.')
  else if (blocker === 'offline') { description = t('Der Fernzugriff ist gerade nicht online. Koppeln geht wieder, sobald er verbunden ist.'); button = true }
  else { description = t('Zeigt einen QR-Code und einen Link für das neue Gerät. Der Code gilt einmal und 10 Minuten.'); button = true }
  return (
    <SettingsGroup title={t('Koppeln')} testID="devices-pair-group">
      <SettingRow label={t('Neues Gerät koppeln')} description={description} testID="devices-pair-row">
        {button && (
          <Button size="sm" disabled={blocker === 'offline'} onPress={onPair} testID="devices-pair">
            <Icon as={QrIcon} size={16} tone="primary-foreground" /><Text>{t('Koppeln')}</Text>
          </Button>
        )}
      </SettingRow>
    </SettingsGroup>
  )
}

function DeviceRow({ d, current, now, manage, renews, onRename, onRemove }: { d: Device; current: boolean; now: number; manage: boolean; renews: boolean; onRename: () => void; onRemove: () => void }) {
  const exp = expiryOf(d, now)
  const label = (
    <View className="flex-row flex-wrap items-center gap-1.5">
      <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch', exp === 'expired' && 'text-muted-foreground line-through')} numberOfLines={1}>{d.name}</Text>
      {current && <Badge variant="info" testID="device-current"><Text>{t('Dieses Gerät')}</Text></Badge>}
      {exp === 'expired' && <Badge variant="danger" testID={`device-expired-${d.id}`}><Text>{t('Abgelaufen')}</Text></Badge>}
      {exp === 'soon' && <Badge variant="warning"><Text>{t('Läuft bald ab')}</Text></Badge>}
    </View>
  )
  const paired = d.addedBy ? t('gekoppelt am {date} von {by}', { date: deviceDate(d.createdAt), by: d.addedBy }) : t('gekoppelt am {date}', { date: deviceDate(d.createdAt) })
  // A current backend extends the access of a device that is used (sliding expiry, ADR 0048); an older one does not.
  const date = deviceDate(d.expiresAt)
  const expiry = exp === 'expired' ? t('abgelaufen am {date}', { date })
    : !renews ? t('gültig bis {date}', { date })
    : exp === 'soon' ? t('läuft am {date} ab, wenn es bis dahin nicht genutzt wird', { date })
    : t('gültig bis {date}, Nutzung verlängert', { date })
  const description = (
    <View className="gap-0.5">
      <Text className="text-xs text-muted-foreground">{`${viaLabel(d)} · ${t('zuletzt {when}', { when: relTime(d.lastSeen / 1000) || t('gerade') })}`}</Text>
      <Text className="text-xs text-muted-foreground">{`${paired} · ${expiry}`}</Text>
    </View>
  )
  return (
    <SettingRow label={label} description={description} testID={`device-${d.id}`}>
      {manage && (
        <>
          <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={onRename} accessibilityLabel={t('„{name}“ umbenennen', { name: d.name })} testID={`device-rename-${d.id}`}><Icon as={Pencil} size={16} tone="muted-foreground" /></Button>
          <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={onRemove} accessibilityLabel={t('„{name}“ entfernen', { name: d.name })} testID={`device-remove-${d.id}`}><Icon as={Trash2} size={16} tone="destructive" /></Button>
        </>
      )}
    </SettingRow>
  )
}

function RenameDialog({ device, onClose, onSaved }: { device: Device | null; onClose: () => void; onSaved: (devices: Device[]) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [forId, setForId] = useState<string | null>(null)
  if (device && device.id !== forId) { setForId(device.id); setName(device.name); setError(null) }
  const clean = name.replace(/\s+/g, ' ').trim()
  const save = async () => {
    if (!device || !clean) return
    setBusy(true)
    try { onSaved((await renameDevice(device.id, clean)).devices) } catch (e) { setError(deviceError(e)) } finally { setBusy(false) }
  }
  return (
    <DeviceDialog
      open={!!device}
      onClose={onClose}
      title={t('Gerät umbenennen')}
      subtitle={t('So erscheint es auf allen deinen Geräten.')}
      testID="device-rename-dialog"
      footer={(
        <>
          <Button variant="outline" onPress={onClose}><Text>{t('Abbrechen')}</Text></Button>
          <Button disabled={!clean || busy || clean === device?.name} onPress={save} testID="device-rename-save"><Text>{t('Speichern')}</Text></Button>
        </>
      )}
    >
      <View className="gap-1.5">
        <Input value={name} onChangeText={(v) => { setName(v); setError(null) }} maxLength={DEVICE_NAME_MAX} autoFocus={Platform.OS === 'web'} onSubmitEditing={save} returnKeyType="done" accessibilityLabel={t('Name')} testID="device-rename-input" />
        <Text className="text-xs tabular-nums text-muted-foreground">{`${[...name].length}/${DEVICE_NAME_MAX}`}</Text>
        {!!error && <Text className="text-sm text-destructive" testID="device-rename-error">{error}</Text>}
      </View>
    </DeviceDialog>
  )
}

function ConfirmDialog({ c, onClose, onConfirm }: { c: Confirm | null; onClose: () => void; onConfirm: (c: Confirm) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => { if (!busy) { setError(null); onClose() } }
  const go = async () => {
    if (!c) return
    setBusy(true)
    setError(null)
    try { await onConfirm(c); onClose() } catch (e) { setError(deviceError(e)) } finally { setBusy(false) }
  }
  const title = !c ? '' : c.kind === 'others' ? t('Alle anderen Geräte entfernen?') : c.self ? t('Dieses Gerät entfernen?') : t('„{name}“ entfernen?', { name: c.device.name })
  const text = !c ? ''
    : c.kind === 'others'
      ? `${c.count === 1 ? t('Ein Gerät verliert sofort den Zugriff.') : t('{n} Geräte verlieren sofort den Zugriff.', { n: c.count })} ${c.hasCurrent ? t('Nur dieses Gerät bleibt verbunden.') : t('Diese App bleibt über den Token verbunden.')} ${t('Offene Verbindungen werden getrennt, Push-Benachrichtigungen an sie enden.')}`
      : c.self
        ? t('„{name}“ ist das Gerät, das du gerade benutzt. Es verliert sofort den Zugriff, und die App zeigt danach die Kopplung. Um wieder zu verbinden, brauchst du einen neuen Code von einem anderen Gerät oder vom Rechner des Backends.', { name: c.device.name })
        : t('„{name}“ verliert sofort den Zugriff: offene Verbindungen werden getrennt, Push-Benachrichtigungen an das Gerät enden. Später koppeln geht wieder, mit einem neuen Code.', { name: c.device.name })
  const action = !c ? '' : c.kind === 'others' ? t('Alle anderen entfernen') : c.self ? t('Dieses Gerät entfernen') : t('Entfernen')
  return (
    <DeviceDialog
      open={!!c}
      onClose={close}
      title={title}
      testID="device-confirm"
      footer={(
        <>
          <Button variant="outline" onPress={close} disabled={busy} testID="device-confirm-no"><Text>{t('Abbrechen')}</Text></Button>
          <Button variant="destructive" onPress={go} disabled={busy} testID="device-confirm-yes"><Icon as={c?.kind === 'others' ? Users : Trash2} size={16} tone="destructive" /><Text>{action}</Text></Button>
        </>
      )}
    >
      <Text className="text-sm" testID="device-confirm-text">{text}</Text>
      {!!error && <Text className="text-sm text-destructive">{error}</Text>}
    </DeviceDialog>
  )
}

function ProxyNotice({ url }: { url: string | null }) {
  // A relative page of the proxy only makes sense in the browser that is on its origin.
  const usable = !!url && (/^https?:\/\//.test(url) || Platform.OS === 'web')
  return (
    <Notice tone="info" icon={Users} title={t('Geräte verwaltet der Proxy')} testID="devices-proxy">
      <Text className="text-sm">{t('Dieses Backend läuft hinter einem Proxy, der Anmeldung und Geräte übernimmt. Koppeln und Entfernen geht auf seiner Seite.')}</Text>
      {usable && <Button variant="outline" size="sm" className="self-start" onPress={() => Linking.openURL(url!).catch(() => {})} testID="devices-proxy-open"><Text>{t('Geräte-Seite öffnen')}</Text></Button>}
    </Notice>
  )
}
