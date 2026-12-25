// The phone's bottom sheet and its menu rows: attach choices, card actions, the model picker, the More tab's list.
import { useEffect, useState, type ReactNode } from 'react'
import { Modal, Pressable, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, type LucideIcon } from 'lucide-react-native'
import { Text } from './text'
import { Icon } from './icon'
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
 */
export function BottomSheet({ open, onClose, children, testID }: { open: boolean; onClose: () => void; children: ReactNode; testID?: string }) {
  const insets = useSafeAreaInsets()
  useLayer(open)
  const [mounted, setMounted] = useState(open)
  const [height, setHeight] = useState(0)
  const y = useSharedValue(1000)
  const fade = useSharedValue(0)

  useEffect(() => {
    if (open) { setMounted(true); return }
    if (!mounted) return
    fade.value = withTiming(0, OUT)
    y.value = withTiming(height || 600, OUT, (done) => { if (done) runOnJS(setMounted)(false) })
  }, [open])
  // Slide in once the sheet's height is known.
  useEffect(() => {
    if (!open || !height) return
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
  if (!mounted) return null
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        {/* Animated.Views only animate; their looks sit on plain Views (NativeWind does not style reanimated's views on the web). */}
        <Animated.View style={[StyleSheet.absoluteFill, backdrop]}>
          <Pressable className="flex-1 bg-scrim/40" onPress={onClose} accessibilityRole="button" testID={testID ? `${testID}-scrim` : undefined} />
        </Animated.View>
        <View className="flex-1 justify-end" pointerEvents="box-none">
          <GestureDetector gesture={pan}>
            <Animated.View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={[SHEET, panel, !height && { opacity: 0 }]}>
              <View className="rounded-t-2xl border-t border-border bg-background px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }} testID={testID}>
                <View className="mb-2 h-1 w-10 self-center rounded-full bg-border" />
                {children}
              </View>
            </Animated.View>
          </GestureDetector>
        </View>
      </GestureHandlerRootView>
    </Modal>
  )
}

/** The small caps line over a sheet's rows. */
export function SheetTitle({ children }: { children: ReactNode }) {
  return <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground" numberOfLines={1}>{children}</Text>
}

/**
 * One row of a sheet menu: icon, label, an optional context line under it; `selected` tints it and adds a check.
 * `quiet`: a secondary row (e.g. "Manage …" under the list), muted.
 */
export function SheetItem({ icon, label, hint, selected, quiet, onPress, testID }: { icon: LucideIcon; label: string; hint?: string; selected?: boolean; quiet?: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      aria-checked={selected}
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
