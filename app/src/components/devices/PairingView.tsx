// Pairing a new device from the app (ADR 0048): a one-time code as QR and link, with a countdown. When the new
// device redeems it, the live event `pairing` switches the view to "paired" (without a live stream it asks the
// backend every few seconds). Closing or cancelling invalidates the code at once, which also closes the iroh
// gateway's pairing window unless another code is open.
import { useEffect, useRef, useState } from 'react'
import { Platform, Share, View, useWindowDimensions } from 'react-native'
import { CircleCheck, Copy, RefreshCw, Share2, TimerOff } from 'lucide-react-native'
import type { Device, PairingCode } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Notice } from '@/components/ui/notice'
import { cancelPairing, createPairing, deviceError, loadRemote, onDevicesEvent, pairingOpen, viaLabel } from '@/lib/devices'
import { copyText } from '@/lib/clipboard'
import { isDesktop } from '@/lib/desktop'
import { layoutFor } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { t } from '@/lib/i18n'
import { DeviceDialog } from './DeviceDialog'
import { QrCode } from './QrCode'

type Phase =
  | { kind: 'loading' }
  | { kind: 'code'; code: PairingCode }
  | { kind: 'expired' }
  | { kind: 'cancelled' }
  | { kind: 'paired'; device: Device }
  | { kind: 'error'; message: string }

const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const webShare = () => (Platform.OS === 'web' && !isDesktop && typeof navigator !== 'undefined' && typeof navigator.share === 'function')
const canShare = () => Platform.OS !== 'web' || webShare()

async function shareLink(link: string) {
  try {
    if (Platform.OS === 'web') await navigator.share({ url: link })
    else await Share.share(Platform.OS === 'ios' ? { url: link } : { message: link })
  } catch { /* dismissed */ }
}

export function PairingView({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [now, setNow] = useState(Date.now())
  const live = useStore((s) => s.live)
  const openId = useRef<string | null>(null)
  const { width } = useWindowDimensions()
  const wide = layoutFor(width) === 'desktop'

  const mint = () => {
    setPhase({ kind: 'loading' })
    createPairing().then(
      (code) => { openId.current = code.id; setNow(Date.now()); setPhase({ kind: 'code', code }) },
      (e) => setPhase({ kind: 'error', message: deviceError(e) }),
    )
  }
  /** Invalidates the open code (closing, cancelling, a new code); fire and forget. */
  const dropCode = () => {
    const id = openId.current
    openId.current = null
    if (id) cancelPairing(id).catch(() => {})
  }

  useEffect(() => {
    if (!open) return
    mint()
    return dropCode
  }, [open])

  // The code was redeemed or cancelled elsewhere.
  useEffect(() => onDevicesEvent((e) => {
    if (e.name !== 'pairing' || e.data.id !== openId.current) return
    openId.current = null
    setPhase(e.data.status === 'paired' && e.data.device ? { kind: 'paired', device: e.data.device } : { kind: 'cancelled' })
  }), [])

  // Countdown; at zero the code is dead on the backend too.
  const code = phase.kind === 'code' ? phase.code : null
  useEffect(() => {
    if (!code) return
    const timer = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= code.expiresAt) { openId.current = null; setPhase({ kind: 'expired' }) }
    }, 1000)
    return () => clearInterval(timer)
  }, [code?.id])

  // No live stream (reconnecting, an old transport): ask every few seconds whether the code is still open.
  useEffect(() => {
    if (!code || live) return
    const timer = setInterval(async () => {
      const r = await pairingOpen(code.id).catch(() => null)
      if (!r || r.open || openId.current !== code.id) return
      openId.current = null
      const info = await loadRemote().catch(() => null)
      const device = info?.devices.filter((d) => d.createdAt >= code.expiresAt - 10 * 60_000 - 5000).sort((a, b) => b.createdAt - a.createdAt)[0]
      setPhase(device ? { kind: 'paired', device } : { kind: 'expired' })
    }, 4000)
    return () => clearInterval(timer)
  }, [code?.id, live])

  const close = () => { dropCode(); onClose() }
  const again = () => { dropCode(); mint() }
  const qrSize = wide ? 224 : Math.min(260, width - 96)

  const footer = phase.kind === 'paired' ? (
    <>
      <Button variant="outline" onPress={again} testID="pairing-again"><Text>{t('Noch ein Gerät koppeln')}</Text></Button>
      <Button onPress={close} testID="pairing-done"><Text>{t('Fertig')}</Text></Button>
    </>
  ) : phase.kind === 'code' ? (
    <Button variant="outline" onPress={close} testID="pairing-cancel"><Text>{t('Abbrechen')}</Text></Button>
  ) : (
    <>
      {phase.kind !== 'loading' && <Button variant="outline" onPress={again} testID="pairing-new-code"><Icon as={RefreshCw} size={16} /><Text>{t('Neuer Code')}</Text></Button>}
      <Button variant={phase.kind === 'loading' ? 'outline' : 'default'} onPress={close} testID="pairing-close"><Text>{t('Schließen')}</Text></Button>
    </>
  )

  return (
    <DeviceDialog
      open={open}
      onClose={close}
      title={phase.kind === 'paired' ? t('Gerät gekoppelt') : t('Neues Gerät koppeln')}
      subtitle={phase.kind === 'code' || phase.kind === 'loading' ? t('Scanne den Code mit der Kamera des neuen Geräts oder öffne den Link dort. Er gilt einmal.') : undefined}
      footer={footer}
      testID="pairing-view"
    >
      {phase.kind === 'loading' && <View className="items-center justify-center py-10"><Spinner /><Text className="pt-3 text-sm text-muted-foreground">{t('Code wird erstellt …')}</Text></View>}
      {phase.kind === 'error' && <Notice tone="danger" icon={TimerOff} title={t('Kein Code')} testID="pairing-error"><Text className="text-sm">{phase.message}</Text></Notice>}
      {(phase.kind === 'expired' || phase.kind === 'cancelled') && (
        <Notice tone="warning" icon={TimerOff} title={phase.kind === 'expired' ? t('Code abgelaufen') : t('Code abgebrochen')} testID="pairing-expired">
          <Text className="text-sm">{t('Der Code gilt nicht mehr. Hol dir einen neuen, wenn du ein Gerät koppeln willst.')}</Text>
        </Notice>
      )}
      {phase.kind === 'code' && (
        <View className="items-center gap-3" testID="pairing-code">
          {phase.code.qr
            ? <QrCode qr={phase.code.qr} size={qrSize} label={t('Kopplungscode für ein neues Gerät')} testID="pairing-qr" />
            : <Text className="text-sm text-muted-foreground">{t('Dieses Backend liefert keinen QR-Code, nur den Link.')}</Text>}
          <Text className="text-sm tabular-nums text-muted-foreground" testID="pairing-countdown">{t('Noch {time} gültig', { time: mmss(phase.code.expiresAt - now) })}</Text>
          <Text selectable className="self-stretch rounded-lg bg-muted px-3 py-2 font-mono text-xs text-muted-foreground" numberOfLines={2} testID="pairing-link">{phase.code.link}</Text>
          <View className="flex-row flex-wrap justify-center gap-2">
            <Button variant="outline" size="sm" onPress={() => copyText(phase.code.link)} testID="pairing-copy"><Icon as={Copy} size={16} /><Text>{t('Link kopieren')}</Text></Button>
            {canShare() && <Button variant="outline" size="sm" onPress={() => shareLink(phase.code.link)} testID="pairing-share"><Icon as={Share2} size={16} /><Text>{t('Teilen')}</Text></Button>}
          </View>
        </View>
      )}
      {phase.kind === 'paired' && (
        <View className="items-center gap-2 py-4" testID="pairing-success">
          <Icon as={CircleCheck} size={40} tone="success" />
          <Text className="text-base font-medium">{t('„{name}“ ist jetzt verbunden.', { name: phase.device.name })}</Text>
          <Text className="text-sm text-muted-foreground">{viaLabel(phase.device)}</Text>
          <Text className="text-center text-xs text-muted-foreground">{t('Deine anderen Geräte bekommen dazu eine Meldung in der Inbox.')}</Text>
        </View>
      )}
    </DeviceDialog>
  )
}
