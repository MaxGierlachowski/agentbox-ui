// Keeps its bottom edge (a composer) right above the soft keyboard, by padding its bottom.
//
// React Native's KeyboardAvoidingView compares its onLayout frame, which is relative to its PARENT, with
// the keyboard's top edge in window coordinates. Under a header, or inside a tab of the home screen, it
// pads too little by everything above its parent, and the composer stays (partly) under the keyboard:
// on Android (edge-to-edge, the window is not resized, the app has to move out of the way itself) and
// on iOS alike. This one measures itself in the window whenever the keyboard shows or its layout changes.
//
// iOS page sheets (presentation 'modal' or 'pageSheet') do not work with it: React Native measures up to the sheet, not
// up to the window, so the padding is short by the gap above the sheet and the composer ends up under the keyboard.
// Screens with a composer are cards or 'fullScreenModal' (test/modal-screens.test.ts).
//
// `restInset`: the bottom padding while the keyboard is closed (the home indicator / navigation bar). The
// keyboard covers that area, so it is not added on top of the keyboard (no double gap above it).
// `onShow`: the keyboard came up (closed → open), after the padding is applied: e.g. scroll to the newest message.
// Web (incl. the PWA in a mobile browser): a plain View. The browser shrinks the viewport by itself.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { Keyboard, LayoutAnimation, Platform, View, type KeyboardEvent, type ViewProps } from 'react-native'

const NATIVE = Platform.OS === 'ios' || Platform.OS === 'android'

// iOS: the padding moves with the keyboard (Android sends its events once the keyboard is up).
function animate(e: KeyboardEvent | null | undefined) {
  if (Platform.OS !== 'ios' || !e?.duration) return
  const duration = Math.max(e.duration, 10)
  LayoutAnimation.configureNext({ duration, update: { duration, type: LayoutAnimation.Types[e.easing] || 'keyboard' } })
}

export function KeyboardAvoider({ enabled = true, restInset = 0, onShow, style, onLayout, children, ...props }: ViewProps & { enabled?: boolean; restInset?: number; onShow?: () => void }) {
  const view = useRef<ComponentRef<typeof View>>(null)
  const event = useRef<KeyboardEvent | null>(null)
  const onShowRef = useRef(onShow)
  onShowRef.current = onShow
  // How far the keyboard reaches into this view; null: the keyboard is closed.
  const [overlap, setOverlapState] = useState<number | null>(null)
  const current = useRef<number | null>(null)
  const setOverlap = useCallback((next: number | null, e?: KeyboardEvent | null) => {
    if (current.current === next) return
    current.current = next
    animate(e)
    setOverlapState(next)
  }, [])
  const active = enabled && NATIVE

  const measure = useCallback((shown: boolean) => {
    const e = event.current
    if (!e) { setOverlap(null); return }
    view.current?.measureInWindow((_x, y, _w, h) => {
      // The keyboard may have closed while measuring.
      if (event.current !== e) return
      setOverlap(Math.max(0, Math.round(y + h - e.endCoordinates.screenY)), e)
      if (shown) requestAnimationFrame(() => onShowRef.current?.())
    })
  }, [setOverlap])

  useEffect(() => {
    if (!active) { event.current = null; setOverlap(null); return }
    const show = (e: KeyboardEvent) => { const opening = !event.current; event.current = e; measure(opening) }
    const hide = (e?: KeyboardEvent) => { event.current = null; setOverlap(null, e) }
    // iOS: the "will" events (in step with the keyboard); Android only sends "did" events.
    const subs = Platform.OS === 'ios'
      ? [Keyboard.addListener('keyboardWillShow', show), Keyboard.addListener('keyboardWillHide', hide)]
      : [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidHide', hide)]
    // Mounted while the keyboard is already up (e.g. New chat → the thread, field still focused).
    const metrics = Keyboard.isVisible() ? Keyboard.metrics() : undefined
    if (metrics && !event.current) show({ endCoordinates: metrics, startCoordinates: metrics, duration: 0, easing: 'keyboard', isEventFromThisApp: true } as KeyboardEvent)
    return () => subs.forEach((s) => s.remove())
  }, [active, measure, setOverlap])

  const paddingBottom = active && overlap != null ? Math.max(overlap, restInset) : restInset
  return (
    <View
      ref={view}
      style={[style, { paddingBottom }]}
      onLayout={(e) => { onLayout?.(e); if (event.current) measure(false) }}
      {...props}
    >
      {children}
    </View>
  )
}
