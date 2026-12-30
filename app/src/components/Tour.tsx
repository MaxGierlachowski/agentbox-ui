// The tour (Doop: page feature/skills-search-tour, "Onboarding · Tour"; design-changes/onboarding-tour.md): the screen
// dims, one element of the app gets a glowing ring and a coach mark explains it. Both glide from step to step. Its last
// button opens the first task. Taps outside the coach mark do nothing; Esc, the X and Android back skip.
import { useEffect, useRef, useState, type Ref } from 'react'
import { AccessibilityInfo, Animated, BackHandler, Easing, Platform, Pressable, View, useWindowDimensions } from 'react-native'
import { useColorScheme } from 'nativewind'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { endTour, goTour, measureTarget, measureView, resumeTour, useTourStep, type Node, type Rect } from '@/lib/tour'
import { useSetup, useSetupCards } from '@/lib/box-setup'
import { repoOf } from '@/lib/first-tasks'
import { layoutFor, showNewChat, useLayer } from '@/lib/nav'
import { setPrefs, useStore } from '@/lib/store'
import { useKeydown } from '@/lib/web-input'
import { THEME } from '@/lib/theme'
import { useCan } from '@/lib/me'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'

type Step = { target: string; title: string; text: string }
/** In this order; a step whose element is not on screen is left out. */
const STEPS: Step[] = [
  { target: 'tab-board', title: 'Board', text: 'Jede Aufgabe ist eine Karte. Sie wandert von New über Doing bis Done, und du siehst immer, woran gerade gearbeitet wird und was auf dich wartet.' },
  { target: 'project-switcher', title: 'Projekte', text: 'Ein Projekt hat sein eigenes Board. Hier wechselst du zwischen ihnen und legst neue an.' },
  { target: 'setup-cards', title: 'Deine Einrichtungskarten', text: 'Wenn du sie erledigst, ist Ace fertig eingerichtet. Du kannst aber sofort loslegen.' },
  { target: 'tab-chat', title: 'Chat', text: 'Für schnelle Fragen, die keine eigene Karte brauchen. Hier meldet sich auch Ace, wenn etwas fertig ist oder du entscheiden sollst.' },
  { target: 'tab-inbox', title: 'Inbox', text: 'Alles, was auf dich wartet: Freigaben, Rückfragen und Berichte. Die Zahl zeigt, wie viele gerade offen sind.' },
  { target: 'tab-library', title: 'Skills & MCPs', text: 'Skills sind Anleitungen, MCPs sind Zugänge zu Diensten wie Kalender oder Mail. Hier schaltest du sie an und siehst, auf welchen Geräten sie bereitstehen.' },
  { target: 'header-settings', title: 'Einstellungen', text: 'Hier richtest du Ace, deine Konten und deine Coding Agents ein. Plugins bringen eigene Tabs mit, zum Beispiel Mails. Weitere schaltest du unter Einstellungen › Plugins dazu.' },
  { target: 'new-chat', title: 'Deine erste Aufgabe', text: 'Hier fängst du an, wenn etwas zu tun ist.' },
]
const LAST = STEPS.length - 1
const WIDTH = 300
const EDGE = 16
/** From the ring to the coach mark. */
const GAP = 15
/** How often the elements are measured again: cards and banners may come and go under the tour. */
const MEASURE_MS = 400
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1)
const PRIMARY = THEME.dark.primary
/** color-mix(in srgb, a p, b) of two #rrggbb colours. */
const mix = (a: string, b: string, p: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('')

type Place = { ring: Rect; radius: number; left: number; top: number; arrow: number; side: 'below' | 'above' | 'none' }

/**
 * Where ring and coach mark go for an element. The ring sits inside a phone's bottom tab (7 / 3 px) and 3 px around
 * everything else. The coach mark (`tall` px high) goes under it, else over it, else beside it, else to the bottom of
 * the screen, always inside the window.
 */
function place(id: string, r: Rect, area: Rect, desktop: boolean, top: number, tall: number): Place {
  const [dx, dy] = !desktop && id.startsWith('tab-') ? [7, 3] : [-3, -3]
  const x = Math.max(4, r.x - area.x + dx)
  const y = Math.max(4, r.y - area.y + dy)
  const ring = { x, y, width: Math.min(r.width - 2 * dx, area.width - x - 4), height: Math.min(r.height - 2 * dy, area.height - y - 4) }
  const radius = !desktop && id === 'new-chat' ? ring.height / 2 : desktop ? 10 : 14
  const width = Math.min(WIDTH, area.width - 2 * EDGE)
  const under = y + ring.height + GAP
  const side = under + tall < area.height - 8 ? 'below' : y - GAP - tall > top ? 'above' : 'none'
  const beside = side === 'none' && x + ring.width + GAP + width < area.width - 8
  const anchor = !desktop || ring.width < 60 ? x + ring.width / 2 : x + 16
  const left = beside ? x + ring.width + GAP : Math.max(EDGE, Math.min(anchor - (desktop ? 34 : width / 2), area.width - EDGE - width))
  return {
    ring, radius, left, side,
    top: side === 'below' ? under : side === 'above' ? y - GAP - tall : beside ? Math.max(top, y) : area.height - tall - (desktop ? 24 : 84),
    arrow: Math.max(14, Math.min(anchor - left - 6, width - 26)),
  }
}

/** The texts that depend on what the box has: repos as projects, ideas to start with, an AI that can answer. */
function useSteps(): { steps: Step[]; begin: boolean } {
  const repos = useStore((s) => !!s.places?.projects.some(repoOf))
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const noAi = useSetup()?.areas.find((a) => a.id === 'ai')?.done === false
  const steps = STEPS.map((s) => {
    if (s.target === 'project-switcher' && repos) return { ...s, title: 'Deine Repos sind Projekte', text: 'Jedes Repo, das du mitgebracht hast, ist ein Projekt mit eigenem Board. Hier wechselst du zwischen ihnen.' }
    if (s.target !== 'new-chat' || !onBox) return s
    if (noAi) return { ...s, text: 'Hier fängst du an, wenn etwas zu tun ist. Ace kann antworten, sobald eine KI verbunden ist.' }
    return { ...s, text: repos ? 'Hier fängst du an, wenn etwas zu tun ist. Ace hat ein paar Ideen aus deinen Repos für dich.' : 'Hier fängst du an, wenn etwas zu tun ist. Ace hat ein paar Ideen für dich.' }
  })
  return { steps, begin: !noAi }
}

export function Tour() {
  const step = useTourStep()
  useEffect(() => { resumeTour() }, [])
  return step === null ? null : <Overlay step={step} />
}

function Overlay({ step }: { step: number }) {
  const { width, height } = useWindowDimensions()
  const desktop = layoutFor(width) === 'desktop'
  const insets = useSafeAreaInsets()
  const dark = useColorScheme().colorScheme === 'dark'
  const { steps, begin } = useSteps()
  const ideas = useStore((s) => s.backend?.install === 'agentbox')
  const cards = useSetupCards().length > 0
  const root = useRef<Node>(null)
  const [at, setAt] = useState<Place | null>(null)
  /** The steps whose element is on screen, as places in STEPS. */
  const [shownSteps, setShownSteps] = useState<number[]>([])
  const [tall, setTall] = useState(200)
  const button = useRef<Node>(null)
  const [reduced, setReduced] = useState(false)
  const shown = useRef(false)
  const v = useRef({ x: new Animated.Value(0), y: new Animated.Value(0), w: new Animated.Value(0), h: new Animated.Value(0), left: new Animated.Value(0), top: new Animated.Value(0), enter: new Animated.Value(0) }).current
  const n = Math.max(0, shownSteps.indexOf(step))
  // Without the right to start a task the tour ends one step earlier.
  const start = useCan('cards.create')
  const last = step === LAST || (!start && step === shownSteps.at(-1))

  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {}) }, [])
  // A phone shows one column at a time: the setup cards are in New.
  useEffect(() => { if (cards) setPrefs({ column: 'new' }) }, [cards])
  // An element that is not laid out yet gets a moment; one that stays away has no step.
  useEffect(() => {
    let live = true
    let tries = 0
    const run = async () => {
      if (!root.current) return
      const [area, ...rects] = await Promise.all([measureView(root.current), ...STEPS.map((s) => measureTarget(s.target))])
      if (!live) return
      const found = STEPS.map((_, i) => i).filter((i) => rects[i])
      setShownSteps((before) => (before.join() === found.join() ? before : found))
      const r = rects[step]
      if (r) {
        const to = place(STEPS[step].target, r, area, desktop, insets.top + 8, tall)
        setAt((before) => (JSON.stringify(before) === JSON.stringify(to) ? before : to))
      } else if (++tries > 5) {
        const on = found.find((i) => i > step) ?? found.at(-1)
        if (on !== undefined) goTour(on)
      }
    }
    const raf = requestAnimationFrame(run)
    const timer = setInterval(run, MEASURE_MS)
    return () => { live = false; cancelAnimationFrame(raf); clearInterval(timer) }
  }, [step, width, height, desktop, tall])
  useEffect(() => {
    if (!at) return
    const to = { x: at.ring.x, y: at.ring.y, w: at.ring.width, h: at.ring.height, left: at.left, top: at.top }
    if (!shown.current || reduced) {
      for (const k of Object.keys(to) as (keyof typeof to)[]) v[k].setValue(to[k])
      if (reduced) v.enter.setValue(1)
      else Animated.timing(v.enter, { toValue: 1, duration: 240, easing: EASE, useNativeDriver: false }).start()
      shown.current = true
      return
    }
    Animated.parallel((Object.keys(to) as (keyof typeof to)[]).map((k) => Animated.timing(v[k], { toValue: to[k], duration: 240, easing: EASE, useNativeDriver: false }))).start()
  }, [at, reduced])

  // The keyboard goes on in the coach mark, not in the app behind it.
  useEffect(() => { if (at && Platform.OS === 'web') (button.current as unknown as HTMLElement | null)?.focus({ preventScroll: true }) }, [step, !!at])

  const to = (i: number) => { if (shownSteps[i] !== undefined) goTour(shownSteps[i]) }
  const next = () => (last ? endTour(begin && start ? showNewChat : undefined) : to(n + 1))
  const back = () => (n ? to(n - 1) : endTour())
  useLayer(true)
  useKeydown((e) => {
    if (e.key === 'Escape') { e.preventDefault(); endTour() }
    else if (e.key === 'ArrowRight' && !last) { e.preventDefault(); next() }
    else if (e.key === 'ArrowLeft' && n > 0) { e.preventDefault(); back() }
  })
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { endTour(); return true }); return () => sub.remove() }, [])

  const c = THEME[dark ? 'dark' : 'light']
  const line = mix(PRIMARY, c.border, 0.45)
  const glow = desktop ? `0 0 0 2px ${PRIMARY}, 0 0 24px 4px rgba(97, 95, 255, 0.6)` : `0 0 0 2px ${PRIMARY}, 0 0 26px 5px rgba(97, 95, 255, 0.55)`
  const box = { position: 'absolute' as const, left: v.x, top: v.y, width: v.w, height: v.h, borderRadius: at?.radius }
  const dot = 5
  // The dim: the frame's `0 0 0 9999px`, as far as the screen's diagonal (a smaller shadow for Android to draw).
  const spread = Math.ceil(Math.hypot(width, height))
  return (
    // Every touch lands here: the dimmed app behind does not react (no accidental dismiss either).
    <View ref={root} className="absolute inset-0" style={{ zIndex: 50 }} onStartShouldSetResponder={() => true} testID="tour">
      {at && <>
        <Animated.View pointerEvents="none" style={[box, { boxShadow: `0 0 0 ${spread}px rgba(7, 7, 12, 0.78)`, opacity: v.enter.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }]} />
        <Animated.View pointerEvents="none" style={[box, { boxShadow: glow }]} {...(desktop ? ({ dataSet: { hkAnim: 'ring' } } as object) : {})} />
        <Animated.View
          testID={`tour-step-${n + 1}`}
          onLayout={(e) => setTall(e.nativeEvent.layout.height)}
          accessibilityRole="alert"
          style={{
            position: 'absolute', left: v.left, top: v.top, width: Math.min(WIDTH, width - 2 * EDGE),
            paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: line, backgroundColor: c.popover,
            boxShadow: '0 18px 50px -12px rgba(0, 0, 0, 0.6), 0 0 0 4px rgba(97, 95, 255, 0.14)',
            opacity: v.enter, transform: [{ translateY: v.enter.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }, { scale: v.enter.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) }],
          }}
        >
          {at.side !== 'none' && <View style={{
            position: 'absolute', left: at.arrow, width: 12, height: 12, backgroundColor: c.popover, borderColor: line, borderLeftWidth: 1, borderTopWidth: 1,
            ...(at.side === 'above' ? { bottom: -7, transform: [{ rotate: '225deg' }] } : { top: -7, transform: [{ rotate: '45deg' }] }),
          }} />}
          <Text className="text-meta font-semibold uppercase text-onb-glow" style={{ letterSpacing: 0.88 }}>{t('Tour · {n} von {total}', { n: n + 1, total: shownSteps.length })}</Text>
          <Text className="mt-1 text-base font-semibold text-popover-foreground">{t(steps[step].title)}</Text>
          <Text className="mt-1 text-sm text-muted-foreground" style={{ lineHeight: 21 }}>{t(steps[step].text)}</Text>
          <View className="mt-3 flex-row items-center justify-end gap-2">
            {!last && (
              <View className="mr-auto flex-row items-center" style={{ gap: dot - 1 }}>
                {shownSteps.map((i) => <View key={i} className={i === step ? 'bg-primary' : 'bg-border'} style={{ height: dot, width: i === step ? 14 : dot, borderRadius: dot / 2 }} />)}
              </View>
            )}
            <TourButton testID={n ? 'tour-back' : 'tour-skip'} label={n ? t('Zurück') : t('Überspringen')} onPress={back} />
            <TourButton ref={button} testID="tour-next" label={!last ? t('Weiter@@tour') : !begin || !start ? t('Fertig') : ideas ? t('Ideen zeigen') : t('Aufgabe starten')} onPress={next} primary />
          </View>
          {n > 0 && (
            <Pressable testID="tour-close" onPress={() => endTour()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('Tour überspringen')} className="absolute right-2 top-2 h-7 w-7 items-center justify-center rounded-lg active:bg-muted web:transition-colors web:hover:bg-muted">
              <Icon as={X} size={15} tone="muted-foreground" />
            </Pressable>
          )}
        </Animated.View>
      </>}
    </View>
  )
}

/** The coach mark's buttons: 28 px, radius 8, 13 px medium (Doop: tour-btn / Button sm). */
function TourButton({ ref, label, primary, onPress, testID }: { ref?: Ref<Node>; label: string; primary?: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable ref={ref} testID={testID} onPress={onPress} hitSlop={8} accessibilityRole="button" className={cn('h-7 justify-center rounded-lg px-2.5 web:transition-colors', primary ? 'bg-primary web:hover:bg-primary/85' : 'active:bg-muted web:hover:bg-muted')}>
      <Text className={cn('text-dense font-medium', primary ? 'text-primary-foreground' : 'text-popover-foreground')}>{label}</Text>
    </Pressable>
  )
}
