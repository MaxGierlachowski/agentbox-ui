// The first-start onboarding (Doop: "Onboarding · Handy" / "Onboarding · Desktop", design-changes/onboarding-final-2.md):
// six steps on the frame's own animated stage (components/onboarding/scene.ts), once per device after its first
// connection (lib/onboarding.ts), again from Settings → About. The stage draws and plays; this screen saves:
// Ace on or off and its autonomy, the notification permission, and the first task. The last CTA hands over to the
// tab tour on the board (components/Tour.tsx), "Überspringen" skips both. With ?setup=1 (an agentbox opens it in the
// middle of its setup) there is no first task: it goes back to the setup, and the tour waits for the board.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { HermesSettings } from '@shared/types'
import { SceneHost, type SceneControl } from '@/components/onboarding/SceneHost'
import type { SceneEvent, SceneInit, SceneLevel, SceneStep, SceneText } from '@/components/onboarding/scene'
import { loadBotSettings, saveBotSettings, setTab, toast, useStore } from '@/lib/store'
import { setupNotifications } from '@/lib/notify'
import { automationPush, saveAutomationPush } from '@/lib/push-settings'
import { finishOnboarding } from '@/lib/onboarding'
import { setSharedDraft } from '@/lib/share'
import { closeSettings, isWide, showNewChat } from '@/lib/nav'
import { planTour, startTour } from '@/lib/tour'
import { isDesktop, isMac } from '@/lib/desktop'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { track } from '@/lib/analytics'

type Bot = HermesSettings['systemBot']
const STEPS: SceneStep[] = ['welcome', 'how', 'ace', 'labels', 'notifications', 'ready']
const FIRST_TASK = 'Plan unser Wochenende in Lissabon'
/** The macOS traffic lights sit over the window's top left corner (titleBarStyle "Overlay"). */
const TRAFFIC_LIGHTS = isDesktop && isMac ? 88 : 0

/** The frame's copy, through t(); Ace's name from its settings. */
function texts(name: string): SceneText {
  const lines = (s: string) => s.split('|')
  const [before, after] = t('Das ist {name}.', { name: '\u0000' }).split('\u0000')
  return {
    skip: t('Überspringen'),
    lines: {
      welcome: lines(t('Dein|Assistent.|Denkt mit.')), how: lines(t('Du sagst,|was du brauchst.')), ace: [before, name + after],
      labels: lines(t('Ordnung|von Anfang an.')), notifications: lines(t('Nur wenn es|wirklich zählt.')), ready: lines(t('Start|klar.')),
    },
    sub: {
      welcome: t('Agentbox erledigt Aufgaben für dich und meldet sich, wenn es dich braucht.'),
      how: t('Daraus wird eine Karte. Dein Assistent kümmert sich.'),
      labels: t('Labels sortieren deine Karten. Reisen, Haushalt, Familie.'),
      notifications: t('Fertig, Frage oder Freigabe. Sonst bleibt es still.'),
      ready: t('Womit soll dein Assistent anfangen?'),
    },
    cta: { welcome: t("Los geht's"), how: t('Fortfahren'), ace: t('{name} einschalten', { name }), labels: t('Fortfahren'), notifications: t('Fortfahren'), ready: t('Aufgabe starten') },
    cards: [
      [t('Reisen'), t('Zugtickets Hamburg'), t('Freitag, 2 Personen'), t('Fertig')],
      [t('Familie'), t('Geschenk für Mama'), t('Etwas zum Lesen, bis 40 €'), t('Läuft')],
      [t('Haushalt'), t('Tisch für Samstag'), t('19:30, vier Personen'), t('Wartet auf dich')],
    ],
    labels: ['Reisen', 'Haushalt', 'Arbeit', 'Familie', 'Gesundheit', 'Freunde'].map((l) => t(l)),
    notes: [
      ['AGENTBOX', t('jetzt'), t('Tisch für Samstag'), t('Reserviert für 19:30, vier Personen.')],
      [`${name.toUpperCase()} · ${t('FRAGE')}`, t('vor {n} Min', { n: 2 }), t('Drei Hotels gefunden'), t('Soll ich sie für dich vergleichen?')],
      ['AGENTBOX', t('vor {n} Min', { n: 10 }), t('Fertig: Wochenrückblick'), t('Fünf Punkte für deine Woche.')],
    ],
    trip: t('Wochenende in Lissabon'),
    ace: {
      who: name.toUpperCase(), listening: t('hört zu'), speaking: t('spricht …'),
      caps: [t('Hallo, ich bin {name}. Ich behalte alles für dich im Blick.', { name }), t('Wie viel soll ich selbst entscheiden?'), t('Große Aufgaben teile ich auf. Du bekommst Bescheid, wenn alles fertig ist.')],
      levels: [t('Vorsichtig'), t('Normal'), t('Voll')],
      descs: [t('Fragt vor jeder Aktion.'), t('Erledigt Kleinigkeiten selbst, fragt bei Wichtigem.'), t('Handelt selbst und sagt dir danach Bescheid.')],
      helpers: [t('Hotels'), t('Flug'), t('Tisch')], done: t('Fertig, alles auf deinem Board'), without: t('Ohne {name} weiter', { name }),
    },
  }
}

export default function Onboarding() {
  const insets = useSafeAreaInsets()
  const setup = useLocalSearchParams<{ setup?: string }>().setup === '1'
  // Opened by its address, the page still has to connect.
  const connecting = useStore((s) => s.auth === 'unknown' || s.auth === 'connecting')
  // undefined while loading; null: the backend has no Ace (its step is left out).
  const [bot, setBot] = useState<Bot | null>()
  const [reduced, setReduced] = useState<boolean>()
  const [at, setAt] = useState(0)
  const level = useRef<SceneLevel>('normal')
  const busy = useRef(false)
  const control = useRef<SceneControl>(null)
  useEffect(() => {
    if (connecting) return
    const slow = setTimeout(() => setBot((b) => (b === undefined ? null : b)), 4000)
    loadBotSettings().then((v) => { level.current = v.settings.systemBot.autonomy; setBot(v.settings.systemBot) }).catch(() => setBot(null)).finally(() => clearTimeout(slow))
    return () => clearTimeout(slow)
  }, [connecting])
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => setReduced(false)) }, [])
  const steps = useMemo(() => STEPS.filter((s) => (s !== 'ace' || bot) && (s !== 'ready' || !setup)), [bot, setup])
  // Built once both are known: a new init would start the stage over.
  const init = useMemo<SceneInit | null>(() => (bot === undefined || reduced === undefined ? null : {
    steps, level: level.current, text: texts(bot?.name || 'Ace'), reduced,
    insets: { top: insets.top, bottom: insets.bottom, left: TRAFFIC_LIGHTS },
  }), [bot === undefined, reduced === undefined])

  // Only the step's name: where new users stop (docs/analytics.md).
  useEffect(() => { if (init) track('onboarding_step', { step: steps[at] }) }, [!!init, at])

  /** Back to the box's setup, which opens the board at its end. */
  const backToSetup = async (skipped: boolean) => {
    track('onboarding_completed', { skipped, step: steps[at] })
    await finishOnboarding()
    if (!skipped) await planTour()
    window.location.assign('/onboarding/')
  }
  /** To the board; from the last CTA the tab tour runs there first, then the first task opens. */
  const finish = async (task?: string) => {
    track('onboarding_completed', { skipped: !task, step: steps[at] })
    await finishOnboarding()
    setTab('board')
    if (isWide()) closeSettings()
    if (router.canGoBack()) router.dismissTo('/')
    else router.replace('/')
    if (task) startTour(() => { setSharedDraft({ text: t(task), imageUri: null }); showNewChat() })
  }
  /** Saves what the step stands for, then the stage plays on. */
  const next = async (save: () => Promise<unknown>) => {
    if (busy.current) return
    busy.current = true
    try { await save() } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error') }
    busy.current = false
    haptic('select')
    if (setup && at === steps.length - 1) { backToSetup(false); return }
    setAt((i) => Math.min(i + 1, steps.length - 1))
    control.current?.advance()
  }
  const onEvent = (e: SceneEvent) => {
    if (e.type === 'pick') { level.current = e.level; haptic('select'); return }
    if (e.type === 'skip') { if (setup) backToSetup(true); else finish(); return }
    if (e.type === 'without') { track('onboarding_ace', { enabled: false }); next(() => saveBotSettings({ systemBot: { enabled: false } })); return }
    if (e.step === 'ready') { finish(FIRST_TASK); return }
    next(async () => {
      if (e.step === 'ace') { track('onboarding_ace', { enabled: true, autonomy: level.current }); await saveBotSettings({ systemBot: { enabled: true, autonomy: level.current } }) }
      if (e.step === 'notifications') {
        const p = automationPush()
        await saveAutomationPush({ automations: p.automations !== false, agents: p.agents !== false, systemBot: p.systemBot !== false })
        track('notifications_answered', { granted: await setupNotifications(true).catch(() => false) })
      }
    })
  }

  return (
    <View className="flex-1 bg-onb-stage" testID={`onboarding-${steps[at]}`}>
      <StatusBar style="light" />
      {init && <SceneHost init={init} onEvent={onEvent} control={control} />}
    </View>
  )
}
