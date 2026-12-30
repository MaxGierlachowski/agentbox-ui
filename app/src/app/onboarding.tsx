// The first-start onboarding (Doop: "Onboarding · Handy" / "Onboarding · Desktop", design-changes/onboarding-final-2.md):
// six steps on the frame's own animated stage (shared/ace/scene.ts), once per device after its first
// connection (lib/onboarding.ts), again from Settings → About. The stage draws and plays; this screen saves:
// Ace on or off and its autonomy, the notification permission, and the first task (for who may give one). The last CTA
// hands over to the tab tour on the board (components/Tour.tsx), "Überspringen" skips both. With ?setup=1 (an agentbox opens it in the
// middle of its setup) there is no first task: it goes back to the setup, and the tour waits for the board. With
// ?next=setup the setup is the chat with Ace in this app (app/setup.tsx).
import { useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { HermesSettings } from '@shared/types'
import { SceneHost, type SceneControl } from '@/components/onboarding/SceneHost'
import { AceWaiting } from '@/components/ace/AceWaiting'
import type { SceneEvent, SceneInit, SceneLevel, SceneStep } from '@shared/ace/scene'
import { sceneText } from '@shared/ace/scene-text'
import { loadBotSettings, saveBotSettings, setTab, toast, useStore } from '@/lib/store'
import { setupNotifications } from '@/lib/notify'
import { automationPush, saveAutomationPush } from '@/lib/push-settings'
import { finishOnboarding } from '@/lib/onboarding'
import { useCan } from '@/lib/me'
import { loadMe } from '@/lib/people'
import { setSharedDraft } from '@/lib/share'
import { closeSettings, isWide, showNewChat } from '@/lib/nav'
import { planTour, startTour } from '@/lib/tour'
import { isDesktop, isMac } from '@/lib/desktop'
import { haptic } from '@/lib/haptics'
import { useDark } from '@/lib/use-dark'
import { t } from '@/lib/i18n'
import { track } from '@/lib/analytics'

type Bot = HermesSettings['systemBot']
const STEPS: SceneStep[] = ['welcome', 'how', 'ace', 'labels', 'notifications', 'ready']
const FIRST_TASK = 'Plan unser Wochenende in Lissabon'
/** The macOS traffic lights sit over the window's top left corner (titleBarStyle "Overlay"). */
const TRAFFIC_LIGHTS = isDesktop && isMac ? 88 : 0

export default function Onboarding() {
  useDark()
  const insets = useSafeAreaInsets()
  const params = useLocalSearchParams<{ setup?: string; next?: string }>()
  const toChat = params.next === 'setup'
  const setup = toChat || params.setup === '1'
  // Opened by its address, the page still has to connect.
  const connecting = useStore((s) => s.auth === 'unknown' || s.auth === 'connecting')
  const mayStart = useCan('cards.create')
  // undefined while loading; null: the backend has no Ace (its step is left out).
  const [bot, setBot] = useState<Bot | null>()
  const [reduced, setReduced] = useState<boolean>()
  const [at, setAt] = useState(0)
  const level = useRef<SceneLevel>('normal')
  /** What the owner answered about Ace, for the talk with him. */
  const answer = useRef<SceneLevel | 'off'>(undefined)
  const busy = useRef(false)
  const control = useRef<SceneControl>(null)
  useEffect(() => {
    if (connecting) return
    const slow = setTimeout(() => setBot((b) => (b === undefined ? null : b)), 4000)
    // Who this is comes first: it decides about the last step.
    loadMe().then(loadBotSettings).then((v) => { level.current = v.settings.systemBot.autonomy; setBot(v.settings.systemBot) }).catch(() => setBot(null)).finally(() => clearTimeout(slow))
    return () => clearTimeout(slow)
  }, [connecting])
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => setReduced(false)) }, [])
  const steps = useMemo(() => STEPS.filter((s) => (s !== 'ace' || bot) && (s !== 'ready' || (!setup && mayStart))), [bot, setup, mayStart])
  // Built once both are known: a new init would start the stage over.
  const init = useMemo<SceneInit | null>(() => (bot === undefined || reduced === undefined ? null : {
    steps, level: level.current, text: sceneText(bot?.name || 'Ace', t), reduced,
    insets: { top: insets.top, bottom: insets.bottom, left: TRAFFIC_LIGHTS },
  }), [bot === undefined, reduced === undefined])

  // Only the step's name: where new users stop (docs/analytics.md).
  useEffect(() => { if (init) track('onboarding_step', { step: steps[at] }) }, [!!init, at])

  /** Back to the box's setup, which opens the board at its end. */
  const backToSetup = async (skipped: boolean) => {
    track('onboarding_completed', { skipped, step: steps[at] })
    await finishOnboarding()
    if (toChat) { router.replace(`/setup?intro=seen${answer.current ? `&autonomy=${answer.current}` : ''}`); return }
    if (!skipped) await planTour()
    window.location.assign('/onboarding/')
  }
  /** To the board; from the last CTA the tab tour runs there first, then the first task opens. */
  const finish = async (skipped: boolean, task?: string) => {
    track('onboarding_completed', { skipped, step: steps[at] })
    await finishOnboarding()
    setTab('board')
    if (isWide()) closeSettings()
    if (router.canGoBack()) router.dismissTo('/')
    else router.replace('/')
    if (!skipped) startTour(task ? () => { setSharedDraft({ text: t(task), imageUri: null }); showNewChat() } : undefined)
  }
  /** Saves what the step stands for, then the stage plays on. */
  const next = async (save: () => Promise<unknown>) => {
    if (busy.current) return
    busy.current = true
    try { await save() } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error') }
    busy.current = false
    haptic('select')
    if (at === steps.length - 1) { if (setup) backToSetup(false); else finish(false); return }
    setAt((i) => Math.min(i + 1, steps.length - 1))
    control.current?.advance()
  }
  const onEvent = (e: SceneEvent) => {
    if (e.type === 'pick') { level.current = e.level; haptic('select'); return }
    if (e.type === 'skip') { if (setup) backToSetup(true); else finish(true); return }
    if (e.type === 'without') { track('onboarding_ace', { enabled: false }); answer.current = 'off'; next(() => saveBotSettings({ systemBot: { enabled: false } })); return }
    if (e.step === 'ready') { finish(false, FIRST_TASK); return }
    next(async () => {
      if (e.step === 'ace') { answer.current = level.current; track('onboarding_ace', { enabled: true, autonomy: level.current }); await saveBotSettings({ systemBot: { enabled: true, autonomy: level.current } }) }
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
      {init ? <SceneHost init={init} onEvent={onEvent} control={control} /> : <AceWaiting label={t('Lädt …')} tone="dark" now />}
    </View>
  )
}
