// The tab tour (Doop: "Onboarding · Tour 1–5", desktop and phone; design-changes/onboarding-tour.md): the screen
// dims, one tab gets a glowing ring and a coach mark (Doop component CoachMark) explains it. Ring and coach mark
// glide from tab to tab. Taps outside the coach mark do nothing; Esc / Android back skip.
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, BackHandler, Easing, Pressable, View, useWindowDimensions } from 'react-native'
import { useColorScheme } from 'nativewind'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Text } from '@/components/ui/text'
import { endTour, goTour, measureTarget, measureView, resumeTour, useTourStep, type Node, type Rect } from '@/lib/tour'
import { layoutFor, useLayer } from '@/lib/nav'
import { useKeydown } from '@/lib/web-input'
import { useTabs } from '@/lib/tabs'
import { THEME } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'

const STEPS = [
  { target: 'tab-board', title: 'Board', text: 'Jede Aufgabe ist eine Karte. Sie wandert von New über Doing bis Done, und du siehst immer, woran gerade gearbeitet wird und was auf dich wartet.' },
  { target: 'tab-chat', title: 'Chat', text: 'Für schnelle Fragen, die keine eigene Karte brauchen. Hier meldet sich auch Ace, wenn etwas fertig ist oder du entscheiden sollst.' },
  { target: 'tab-inbox', title: 'Inbox', text: 'Alles, was auf dich wartet: Freigaben, Rückfragen und Berichte. Die Zahl zeigt, wie viele gerade offen sind.' },
  { target: 'tab-library', title: 'Skills & MCPs', text: 'Skills sind Anleitungen, MCPs sind Zugänge zu Diensten wie Kalender oder Mail. Hier schaltest du sie an und siehst, auf welchen Geräten sie bereitstehen.' },
  { target: 'plugins', title: 'Plugins', text: 'Plugins bringen eigene Tabs mit, zum Beispiel Mails. Weitere schaltest du unter Einstellungen › Plugins dazu.' },
]
const WIDTH = 300
const EDGE = 16
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1)
const PRIMARY = THEME.dark.primary
/** color-mix(in srgb, a p, b) of two #rrggbb colours. */
const mix = (a: string, b: string, p: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('')

type Place = { ring: Rect; left: number; arrow: number; above: boolean; edge: number }

/**
 * Where ring and coach mark go for a target. Phone (frames 3E5w80l-- …): the ring sits inside the bottom tab (7 / 3 px),
 * radius 14, the coach mark 17 px above it, centred on the tab and kept 16 px from the edges, its arrow on the tab's
 * centre. Desktop (frames XUW0VgNfwJ …): the ring 3 px around the header tab, radius 10, the coach mark 15 px below,
 * 18 px left of the tab, its arrow 28 px in.
 */
function place(r: Rect & { id: string }, area: Rect, desktop: boolean, top: number): Place {
  const [dx, dy] = desktop ? [-3, -3] : r.id.startsWith('tab-') ? [7, 3] : [0, 0]
  const ring = { x: r.x - area.x + dx, y: r.y - area.y + dy, width: r.width - 2 * dx, height: r.height - 2 * dy }
  const above = ring.y + ring.height / 2 > area.height / 2
  const anchor = desktop ? ring.x + 34 - 18 : ring.x + ring.width / 2
  const width = Math.min(WIDTH, area.width - 2 * EDGE)
  const left = Math.max(EDGE, Math.min(anchor - (desktop ? 34 : width / 2), area.width - EDGE - width))
  const arrow = Math.max(14, Math.min(anchor - left - 6, width - 26))
  return { ring, left, arrow, above, edge: above ? area.height - ring.y + 17 : Math.max(top, ring.y + ring.height + 15) }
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
  const tabs = useTabs()
  const root = useRef<Node>(null)
  const [at, setAt] = useState<Place | null>(null)
  const [reduced, setReduced] = useState(false)
  const shown = useRef(false)
  const v = useRef({ x: new Animated.Value(0), y: new Animated.Value(0), w: new Animated.Value(0), h: new Animated.Value(0), left: new Animated.Value(0), edge: new Animated.Value(0), enter: new Animated.Value(0) }).current
  const last = step === STEPS.length - 1
  // The fifth step points at the phone's "More" tab (artifacts and plugin tabs), on the desktop at the first plugin tab, without plugins at Settings.
  const ids = (s: number) => (STEPS[s].target === 'plugins' ? ['tab-more', ...tabs.filter((x) => x.plugin).map((x) => `tab-${x.id}`), 'header-settings'] : [STEPS[s].target])

  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {}) }, [])
  // Measure the tab (again on resize / rotation); a tab that is not laid out yet is tried a few times.
  useEffect(() => {
    let live = true
    let tries = 0
    const run = async () => {
      const [r, area] = await Promise.all([measureTarget(ids(step)), root.current ? measureView(root.current) : null])
      if (!live) return
      if (!r || !area) { if (tries++ < 20) setTimeout(run, 100); return }
      setAt(place(r, area, desktop, insets.top + 8))
    }
    const raf = requestAnimationFrame(run)
    return () => { live = false; cancelAnimationFrame(raf) }
  }, [step, width, height, desktop, tabs.length])
  useEffect(() => {
    if (!at) return
    const to = { x: at.ring.x, y: at.ring.y, w: at.ring.width, h: at.ring.height, left: at.left, edge: at.edge }
    if (!shown.current || reduced) {
      for (const k of Object.keys(to) as (keyof typeof to)[]) v[k].setValue(to[k])
      if (reduced) v.enter.setValue(1)
      else Animated.timing(v.enter, { toValue: 1, duration: 240, easing: EASE, useNativeDriver: false }).start()
      shown.current = true
      return
    }
    Animated.parallel((Object.keys(to) as (keyof typeof to)[]).map((k) => Animated.timing(v[k], { toValue: to[k], duration: 240, easing: EASE, useNativeDriver: false }))).start()
  }, [at, reduced])

  const next = () => (last ? endTour() : goTour(step + 1))
  const back = () => (step === 0 ? endTour() : goTour(step - 1))
  useLayer(true)
  useKeydown((e) => {
    if (e.key === 'Escape') { e.preventDefault(); endTour() }
    else if (e.key === 'ArrowRight') { e.preventDefault(); next() }
    else if (e.key === 'ArrowLeft' && step > 0) { e.preventDefault(); back() }
  })
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { endTour(); return true }); return () => sub.remove() }, [])

  const c = THEME[dark ? 'dark' : 'light']
  const line = mix(PRIMARY, c.border, 0.45)
  const radius = desktop ? 10 : 14
  const glow = desktop ? `0 0 0 2px ${PRIMARY}, 0 0 24px 4px rgba(97, 95, 255, 0.6)` : `0 0 0 2px ${PRIMARY}, 0 0 26px 5px rgba(97, 95, 255, 0.55)`
  const box = { position: 'absolute' as const, left: v.x, top: v.y, width: v.w, height: v.h, borderRadius: radius }
  const dot = desktop ? 6 : 5
  // The dim: the frame's `0 0 0 9999px`, as far as the screen's diagonal (a smaller shadow for Android to draw).
  const spread = Math.ceil(Math.hypot(width, height))
  return (
    // Every touch lands here: the dimmed app behind does not react (no accidental dismiss either).
    <View ref={root} className="absolute inset-0" style={{ zIndex: 50 }} onStartShouldSetResponder={() => true} testID="tour">
      {at && <>
        <Animated.View pointerEvents="none" style={[box, { boxShadow: `0 0 0 ${spread}px rgba(7, 7, 12, 0.78)`, opacity: v.enter.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }]} />
        <Animated.View pointerEvents="none" style={[box, { boxShadow: glow }]} {...(desktop ? ({ dataSet: { hkAnim: 'ring' } } as object) : {})} />
        <Animated.View
          testID={`tour-step-${step + 1}`}
          accessibilityRole="alert"
          style={{
            position: 'absolute', left: v.left, [at.above ? 'bottom' : 'top']: v.edge, width: Math.min(WIDTH, width - 2 * EDGE),
            paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: line, backgroundColor: c.popover,
            boxShadow: '0 18px 50px -12px rgba(0, 0, 0, 0.6), 0 0 0 4px rgba(97, 95, 255, 0.14)',
            opacity: v.enter, transform: [{ translateY: v.enter.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }, { scale: v.enter.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) }],
          }}
        >
          <View style={{
            position: 'absolute', left: at.arrow, width: 12, height: 12, backgroundColor: c.popover, borderColor: line, borderLeftWidth: 1, borderTopWidth: 1,
            ...(at.above ? { bottom: -7, transform: [{ rotate: '225deg' }] } : { top: -7, transform: [{ rotate: '45deg' }] }),
          }} />
          <Text className="text-meta font-semibold uppercase text-onb-glow" style={{ letterSpacing: 0.88 }}>{t('Tour · {n} von {total}', { n: step + 1, total: STEPS.length })}</Text>
          <Text className="mt-1 text-base font-semibold text-popover-foreground">{t(STEPS[step].title)}</Text>
          <Text className="mt-1 text-sm text-muted-foreground" style={{ lineHeight: 21 }}>{t(STEPS[step].text)}</Text>
          <View className="mt-3 flex-row items-center justify-end gap-2">
            <View className="mr-auto flex-row items-center" style={{ gap: dot }}>
              {STEPS.map((_, i) => <View key={i} className={i === step ? 'bg-primary' : 'bg-border'} style={{ height: dot, width: i === step ? (desktop ? 16 : 14) : dot, borderRadius: dot / 2 }} />)}
            </View>
            <TourButton testID={step === 0 ? 'tour-skip' : 'tour-back'} label={step === 0 ? t('Tour überspringen') : t('Zurück')} onPress={back} />
            <TourButton testID="tour-next" label={last ? t('Fertig') : t('Weiter@@tour')} onPress={next} primary />
          </View>
        </Animated.View>
      </>}
    </View>
  )
}

/** The coach mark's buttons: 28 px, radius 8, 13 px medium (Doop: tour-btn / Button sm). */
function TourButton({ label, primary, onPress, testID }: { label: string; primary?: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} hitSlop={8} accessibilityRole="button" className={cn('h-7 justify-center rounded-lg px-2.5 web:transition-colors', primary ? 'bg-primary web:hover:bg-primary/85' : 'active:bg-muted web:hover:bg-muted')}>
      <Text className={cn('text-dense font-medium', primary ? 'text-primary-foreground' : 'text-popover-foreground')}>{label}</Text>
    </Pressable>
  )
}
