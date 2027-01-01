// The phone's bottom sheet and its menu rows: attach choices, card actions, the model picker, the More tab's list.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, type LucideIcon } from 'lucide-react-native'
import { Text } from './text'
import { Icon } from './icon'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { t } from '@/lib/i18n'
import { useLayer } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { perfShown } from '@/lib/perf'

const IN = { duration: 220, easing: Easing.out(Easing.cubic) }
// On a tablet the sheet keeps a readable width, centred.
const SHEET = { width: '100%', maxWidth: 640, alignSelf: 'center' } as const
const OUT = { duration: 160, easing: Easing.in(Easing.quad) }

/**
 * Bottom sheet: slides in within 220 ms (the RN Modal "slide" animation takes the platform's ~400 ms),
 * dismissed by a tap on the backdrop, the back button or a downward swipe on the sheet.
 * The keyboard pushes it up. With too little room left a ScrollView among the children shrinks and scrolls.
 * `onDismiss` (iOS): the sheet is gone from the screen, see useAfterSheet.
 */
export function BottomSheet({ open, onClose, onDismiss, children, testID }: { open: boolean; onClose: () => void; onDismiss?: () => void; children: ReactNode; testID?: string }) {
  const insets = useSafeAreaInsets()
  useLayer(open)
  const [mounted, setMounted] = useState(open)
  const [height, setHeight] = useState(0)
  const y = useSharedValue(1000)
  const fade = useSharedValue(0)
  const slidIn = useRef(false)

  useEffect(() => {
    if (open) { setMounted(true); return }
    slidIn.current = false
    if (!mounted) return
    fade.value = withTiming(0, OUT)
    y.value = withTiming(height || 600, OUT, (done) => { if (done) runOnJS(setMounted)(false) })
  }, [open])
  // Slide in once the sheet's height is known; a later change (an error line, the keyboard) leaves it where it is.
  useEffect(() => {
    if (!open || !height || slidIn.current) return
    slidIn.current = true
    if (testID) perfShown(`sheet:${testID}`)
    y.value = height
    fade.value = withTiming(1, IN)
    y.value = withTiming(0, IN)
  }, [open, height])

  const pan = Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((e) => { y.value = Math.max(0, e.translationY) })
    .onEnd((e) => {
      if (e.translationY > height * 0.3 || e.velocityY > 800) runOnJS(onClose)()
      else y.value = withSpring(0, { damping: 22, stiffness: 260 })
    })

  const backdrop = useAnimatedStyle(() => ({ opacity: fade.value }))
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  // iOS: hidden, not unmounted, because it reports onDismiss only to a Modal that is still there.
  if (!mounted && Platform.OS !== 'ios') return null
  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} onDismiss={onDismiss} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        {/* Animated.Views only animate; their looks sit on plain Views (NativeWind does not style reanimated's views on the web). */}
        <Animated.View style={[StyleSheet.absoluteFill, backdrop]}>
          <Pressable className="flex-1 bg-scrim/40" onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Schließen')} testID={testID ? `${testID}-scrim` : undefined} />
        </Animated.View>
        <KeyboardAvoider className="flex-1 justify-end" style={{ paddingTop: insets.top }} pointerEvents="box-none">
          <GestureDetector gesture={pan}>
            <Animated.View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={[SHEET, { flexShrink: 1 }, panel, !height && { opacity: 0 }]}>
              {/* The sheet goes on behind the keyboard, whose corners are round and see-through on iOS. */}
              {Platform.OS !== 'web' && <View className="absolute inset-x-0 bg-background" style={{ top: '100%', height: 600 }} />}
              <View className="shrink rounded-t-2xl border-t border-border bg-background px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }} testID={testID}>
                <View className="mb-2 h-1 w-10 self-center rounded-full bg-border" />
                {children}
              </View>
            </Animated.View>
          </GestureDetector>
        </KeyboardAvoider>
      </GestureHandlerRootView>
    </Modal>
  )
}

/**
 * For rows that open something over the app (photo or file picker, share sheet, another Modal). iOS shows it on
 * top of the closing sheet and removes both together, so there it has to wait until the sheet is gone:
 * `afterSheet(run)` in the row, `onDismiss` on the BottomSheet.
 */
export function useAfterSheet() {
  const next = useRef<(() => void) | null>(null)
  const afterSheet = (run: () => void) => { if (Platform.OS === 'ios') next.current = run; else run() }
  const onDismiss = () => { const run = next.current; next.current = null; run?.() }
  return { afterSheet, onDismiss }
}

/** The small caps line over a sheet's rows. */
export function SheetTitle({ children }: { children: ReactNode }) {
  return <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground" numberOfLines={1}>{children}</Text>
}

/** The chosen row of a menu: browsers ignore `checked` on a menu item, phones say it. */
export const menuChoice = (chosen?: boolean) => (Platform.OS === 'web' ? { 'aria-current': chosen || undefined } : { 'aria-checked': chosen })

/**
 * One row of a sheet menu: icon, label, an optional context line under it; `selected` tints it and adds a check.
 * `quiet`: a secondary row (e.g. "Manage …" under the list), muted.
 */
export function SheetItem({ icon, label, accessibilityLabel, hint, selected, quiet, onPress, testID }: { icon: LucideIcon; label: string; accessibilityLabel?: string; hint?: string; selected?: boolean; quiet?: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="menuitem"
      accessibilityLabel={accessibilityLabel ?? label}
      {...menuChoice(selected)}
      className={cn('min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent', selected && 'bg-accent')}
    >
      <Icon as={icon} size={20} tone={selected ? 'primary' : 'muted-foreground'} />
      <View className="min-w-0 flex-1 py-1.5">
        <Text className={cn('text-touch', selected && 'font-medium text-primary', quiet && 'text-muted-foreground')} numberOfLines={1}>{label}</Text>
        {!!hint && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{hint}</Text>}
      </View>
      {selected && <Icon as={Check} size={18} tone="primary" />}
    </Pressable>
  )
}
