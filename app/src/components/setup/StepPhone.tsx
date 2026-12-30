// The owner's phone: a code to scan, then the box says when the phone is there. On a phone itself the link is opened.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Dimensions, View } from 'react-native'
import { encode } from 'uqr'
import { Check, ExternalLink } from 'lucide-react-native'
import { QrCode } from '@/components/devices/QrCode'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, useBox, type BoxDevice, type Pairing } from '@/lib/box-api'
import { loadSetup } from '@/lib/box-setup'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { Foot, Later, Loading, Problem, type StepProps } from './kit'

/** The modules as QrCode reads them: one byte each, row by row. */
export function qr(link: string) {
  const { size, data } = encode(link, { ecc: 'M', border: 0 })
  return { size, bits: btoa(data.flat().map((on) => String.fromCharCode(on ? 1 : 0)).join('')) }
}
/** This is a phone itself: there is no second camera to scan the code with. */
const isPhone = () => { const { width, height } = Dimensions.get('screen'); return Math.min(width, height) < 500 }
const minutes = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** `more`: other ways to use the same code, below it. */
export function StepPhone({ onDone, onLater, action, more }: StepProps & { more?: (pairing: Pairing) => ReactNode }) {
  const { data: devices } = useBox<BoxDevice[]>('devices/list', undefined, 2000)
  const known = useRef<string[]>(undefined)
  const [pairing, setPairing] = useState<Pairing>()
  const [problem, setProblem] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())
  const start = () => { setProblem(null); boxPost<Pairing>('devices/pairStart', { kind: 'phone' }).then((p) => { setPairing(p); setNow(Date.now()) }, (e) => setProblem(errorText(e))) }
  useEffect(() => { start(); const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  if (devices && !known.current) known.current = devices.map((d) => d.id)
  const added = devices?.find((d) => !known.current?.includes(d.id))
  useEffect(() => { if (added) loadSetup() }, [added?.id])

  if (added) {
    return (
      <View className="gap-3" accessibilityLiveRegion="polite" testID="phone-paired">
        <View className="flex-row items-center gap-2.5"><Icon as={Check} size={18} tone="success" /><Text className="flex-1 text-touch font-medium">{t('{name} ist verbunden', { name: added.name })}</Text></View>
        <Foot action={action ?? t('Weiter@@setup')} onPress={onDone} />
      </View>
    )
  }
  const left = pairing ? new Date(pairing.expiresAt).getTime() - now : 0
  return (
    <View className="gap-3">
      {problem ? <Problem text={problem} action={t('Nochmal versuchen')} onPress={start} />
        : !pairing ? <Loading text={t('Der Code wird erstellt …')} />
          : left <= 0 ? <Problem text={t('Der Code ist abgelaufen.')} action={t('Neuer Code')} onPress={start} />
            : isPhone() ? (
              <View className="gap-2">
                <Text className="text-sm">{t('Öffne den Link auf dem Handy, das du mitnehmen möchtest, und leg die App auf deinen Startbildschirm.')}</Text>
                <Button className="self-start" onPress={() => openExternal(pairing.pwaLink)} testID="phone-open"><Text>{t('App auf diesem Handy öffnen')}</Text><Icon as={ExternalLink} size={15} tone="primary-foreground" /></Button>
              </View>
            ) : (
              <View className="flex-row flex-wrap items-center gap-5">
                <QrCode qr={qr(pairing.pwaLink)} size={176} label={t('Code für dein Handy')} testID="phone-qr" />
                <View className="min-w-[200px] flex-1 gap-2">
                  {[t('Öffne die Kamera deines Handys'), t('Halte sie auf den Code'), t('Tippe auf den Link, die App öffnet sich')].map((x, i) => (
                    <View key={x} className="flex-row items-center gap-2.5"><View className="h-6 w-6 items-center justify-center rounded-full bg-muted"><Text className="text-xs font-semibold">{i + 1}</Text></View><Text className="flex-1 text-sm">{x}</Text></View>
                  ))}
                  <Text className="text-xs tabular-nums text-muted-foreground">{t('Der Code gilt noch {time} Minuten.', { time: minutes(left) })}</Text>
                </View>
              </View>
            )}
      {pairing && left > 0 && more?.(pairing)}
      {onLater && <View className="self-start"><Later onPress={onLater} /></View>}
    </View>
  )
}
