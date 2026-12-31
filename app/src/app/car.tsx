import { useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { Check, ShieldAlert } from 'lucide-react-native'
import { Page, Problem } from '@/components/signin/parts'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { accountAddress } from '@/lib/accounts'
import { dropCar, useHeldCar } from '@/lib/car-hold'
import { canReachCar, CarPairingError, pairCar, type CarProblem } from '@/lib/car-pairing'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

type Choice = { id: string; name: string; address: string }

/** The car's code is spent (or gone): only a new one helps. */
const NEEDS_NEW_CODE: CarProblem[] = ['car-secret', 'car-pair']

function problemText(e: CarPairingError, box: string) {
  switch (e.problem) {
    case 'phone-offline': return t('{box} ist gerade nicht erreichbar. Prüfe die Verbindung dieses Telefons und versuch es noch einmal.', { box })
    case 'box-old': return t('{box} ist zu alt, um ein Auto so zu koppeln. Aktualisiere sie, oder melde das Auto mit Mail und Passwort an: „Anders anmelden“ im Auto.', { box })
    case 'not-allowed': return t('{box} erlaubt das Koppeln nur an dem Rechner, auf dem sie läuft.', { box })
    case 'too-many': return t('Gerade sind zu viele Kopplungscodes offen. Warte ein paar Minuten und versuch es noch einmal.')
    case 'car-unreachable': return t('Das Auto antwortet nicht. Ist es online und zeigt es den Code noch? Sonst scanne den Code, den es jetzt zeigt.')
    case 'car-secret': return t('Dieser Code gilt nicht mehr. Scanne den Code, den das Auto jetzt zeigt.')
    case 'car-busy': return t('Das Auto wird gerade schon gekoppelt. Warte einen Moment.')
    case 'car-pair': return t('Das Auto konnte sich bei {box} nicht anmelden. Scanne den neuen Code im Auto und versuch es noch einmal.', { box })
    default: return t('Das hat nicht geklappt: {detail}', { detail: e.detail || e.message })
  }
}

/**
 * A car's QR code (ADR 0057): which box it gets, and the one tap that mints a pairing code and hands it to the car.
 * Reached by the camera (site/car/ opens hermesui://car…), the app's scanner, or after signing in with a code held.
 */
export default function CarScreen() {
  const car = useHeldCar()
  const auth = useStore((s) => s.auth)
  const demo = useStore((s) => s.demo)
  const accounts = useStore((s) => s.accounts)
  const open = useStore((s) => s.account)
  const choices: Choice[] = demo ? [{ id: 'demo', name: t('Demo-Agentbox'), address: '' }] : accounts.map((a) => ({ id: a.id, name: a.name, address: accountAddress(a.target) }))
  const [picked, setPicked] = useState<string | null>(null)
  const chosen = choices.find((c) => c.id === picked) ?? choices.find((c) => c.id === open) ?? choices[0]
  const [step, setStep] = useState<'choose' | 'busy' | 'done'>('choose')
  const [problem, setProblem] = useState<CarPairingError | null>(null)
  const [doneWith, setDoneWith] = useState({ car: '', box: '' })
  const leave = () => { dropCar(); router.replace('/') }
  const carName = car?.name || t('Dein Auto')

  if (step === 'done') {
    return (
      <Page title={t('Auto verbunden')} text={t('„{car}“ ist jetzt mit {box} verbunden. Im Auto geht es von selbst weiter.', doneWith)} testID="car-done">
        <Button size="lg" className="h-12" onPress={() => router.replace('/')} testID="car-finish"><Text>{t('Fertig')}</Text></Button>
      </Page>
    )
  }
  if (!car) {
    return (
      <Page title={t('Kein Code vom Auto')} text={t('Scanne den Code auf dem Bildschirm deines Autos noch einmal.')} testID="car-none">
        <Button size="lg" className="h-12" onPress={() => { dropCar(); router.replace('/scan') }} testID="car-scan"><Text>{t('Code scannen')}</Text></Button>
        <Button variant="ghost" onPress={leave}><Text>{t('Abbrechen')}</Text></Button>
      </Page>
    )
  }
  if (!demo && !canReachCar()) {
    return (
      <Page title={t('Auto verbinden')} text={t('Das geht nur mit der Agentbox-App auf deinem Telefon. Scanne den Code im Auto mit dem Telefon, auf dem die App ist.')} testID="car-no-app">
        <Button variant="outline" size="lg" className="h-12" onPress={leave}><Text>{t('Abbrechen')}</Text></Button>
      </Page>
    )
  }
  if (!demo && auth === 'unpaired') {
    return (
      <Page title={t('Erst anmelden')} text={t('Melde dich auf diesem Telefon bei deiner Agentbox an. Danach geht es hier mit „{car}“ weiter.', { car: carName })} testID="car-signin">
        <Button size="lg" className="h-12" onPress={() => router.replace('/signin')} testID="car-signin-go"><Text>{t('Anmelden')}</Text></Button>
        <Button variant="ghost" onPress={leave}><Text>{t('Abbrechen')}</Text></Button>
      </Page>
    )
  }
  if (!chosen) return <View className="flex-1 items-center justify-center bg-background"><ActivityIndicator /></View>

  const box = chosen.name
  const busy = step === 'busy'
  const pair = async () => {
    setProblem(null)
    setStep('busy')
    try {
      await pairCar(chosen.id, box)
      haptic('success')
      setDoneWith({ car: carName, box })
      setStep('done')
    } catch (e) {
      haptic('warning')
      setProblem(e instanceof CarPairingError ? e : new CarPairingError('failed', e instanceof Error ? e.message : String(e)))
      setStep('choose')
    }
  }
  const newCode = !!problem && NEEDS_NEW_CODE.includes(problem.problem)

  return (
    <Page
      title={t('Auto verbinden')}
      text={car.name ? t('Das Auto „{car}“ möchte sich mit deiner Agentbox verbinden.', { car: car.name }) : t('Ein Auto möchte sich mit deiner Agentbox verbinden.')}
      onBack={busy ? undefined : leave}
      testID="car-screen"
    >
      <View className="gap-2.5" accessibilityRole="radiogroup" testID="car-boxes">
        <Text className="text-sm font-medium">{choices.length > 1 ? t('Mit welcher Agentbox?') : t('Agentbox')}</Text>
        {choices.map((c) => {
          const on = c.id === chosen.id
          return (
            <Pressable
              key={c.id}
              onPress={() => setPicked(c.id)}
              disabled={busy || choices.length === 1}
              className={cn('min-h-16 flex-row items-center gap-3 rounded-xl border bg-background px-3.5 py-3', on ? 'border-primary' : 'border-border active:bg-accent web:hover:bg-muted/50')}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: busy }}
              accessibilityLabel={c.address ? `${c.name}, ${c.address}` : c.name}
              testID={`car-box-${c.id}`}
            >
              <View className="h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><Text className="font-semibold text-primary">{[...c.name][0]?.toUpperCase()}</Text></View>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="font-medium" numberOfLines={1}>{c.name}</Text>
                {!!c.address && <Text className="text-sm text-muted-foreground" numberOfLines={1}>{c.address}</Text>}
              </View>
              {on && choices.length > 1 && <Icon as={Check} size={18} tone="primary" />}
            </Pressable>
          )
        })}
      </View>
      <Notice tone="warning" icon={ShieldAlert} title={t('Nur dein eigenes Auto')} testID="car-warning">
        <Text className="text-sm leading-5">
          {t('Koppel nur, wenn du diesen Code gerade selbst auf dem Bildschirm deines Autos gescannt hast. Das Auto kann danach die Chats von {box} lesen und in deinem Namen schreiben. Hat dir jemand den Code geschickt oder gezeigt, brich ab.', { box })}
        </Text>
      </Notice>
      {!!problem && <Problem>{problemText(problem, box)}</Problem>}
      <View className="gap-2">
        {!newCode && (
          <Button size="lg" className="h-12" onPress={pair} disabled={busy} testID="car-pair">
            {busy ? <View className="flex-row items-center gap-2"><ActivityIndicator color="#fff" /><Text>{t('Verbinde mit dem Auto …')}</Text></View> : <Text>{problem ? t('Noch einmal versuchen') : t('Koppeln')}</Text>}
          </Button>
        )}
        {(newCode || problem?.problem === 'car-unreachable') && (
          <Button size="lg" variant={newCode ? 'default' : 'outline'} className="h-12" onPress={() => { dropCar(); router.replace('/scan') }} testID="car-rescan"><Text>{t('Neuen Code scannen')}</Text></Button>
        )}
        <Button variant="ghost" onPress={leave} disabled={busy} testID="car-cancel"><Text>{t('Abbrechen')}</Text></Button>
      </View>
    </Page>
  )
}
