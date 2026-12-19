// Building blocks of the onboarding's dark stage (Doop: OnbProgress, MatOrb, ChoiceCard, OnbFeature, NotifBanner).
// Motion: 240 ms ease-out cubic-bezier(.2,.8,.2,1), children rise one after another 60 ms apart.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Animated, Easing, Pressable, View } from 'react-native'
import { Check, type LucideIcon } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'

/** --color-onb-glow (tailwind onb.glow), for styles nativewind cannot reach. */
const GLOW = '#8b89ff'
export const EASE = Easing.bezier(0.2, 0.8, 0.2, 1)
let reduceMotion = false
/** The system asks for less motion: loops stay still, entrances are instant. */
export const lessMotion = () => reduceMotion
AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { reduceMotion = v }).catch(() => {})

/** Fades in and rises 12 px, after `index` × 60 ms. */
export function Rise({ index = 0, children, className }: { index?: number; children: ReactNode; className?: string }) {
  const v = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 240, delay: index * 60, easing: EASE, useNativeDriver: true }).start()
  }, [])
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] })
  // className on an inner View: nativewind does not style Animated.View.
  return <Animated.View style={{ opacity: v, transform: [{ translateY }] }}><View className={className}>{children}</View></Animated.View>
}

/** Mat's orb: a glowing circle that breathes. */
export function Orb({ size = 96, label }: { size?: number; label?: string }) {
  const v = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduceMotion) return
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [])
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] })
  const glow = v.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.45] })
  return (
    <View style={{ width: size * 1.6, height: size * 1.6 }} className="items-center justify-center">
      <Animated.View style={{ position: 'absolute', borderRadius: size, backgroundColor: GLOW, width: size * 1.5, height: size * 1.5, opacity: glow, transform: [{ scale }] }} />
      <View className="items-center justify-center overflow-hidden rounded-full border border-white/25 bg-primary" style={{ width: size, height: size, boxShadow: `0 0 ${size * 0.6}px ${GLOW}99` }}>
        <View className="absolute rounded-full bg-white/25" style={{ width: size * 0.9, height: size * 0.9, top: -size * 0.35, left: -size * 0.2 }} />
        {!!label && <Text className="font-bold text-white" style={{ fontSize: size * 0.4 }}>{label}</Text>}
      </View>
    </View>
  )
}

/** The step bar: one segment per step, filled up to the current one. */
export function Progress({ step, count }: { step: number; count: number }) {
  return (
    <View className="flex-1 flex-row gap-1" accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: count, now: step + 1 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} className={cn('h-1 flex-1 rounded-full web:transition-colors', i <= step ? 'bg-onb-glow' : 'bg-white/15')} />
      ))}
    </View>
  )
}

/** A selectable card (single or multi choice). */
export function Choice({ title, description, selected, onPress, icon, testID, children }: { title: string; description?: string; selected: boolean; onPress: () => void; icon?: LucideIcon; testID?: string; children?: ReactNode }) {
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => { haptic('select'); onPress() }}
      className={cn('flex-row gap-3 rounded-xl border p-4 web:transition-colors', selected ? 'border-onb-glow bg-onb-glow/15' : 'border-white/10 bg-white/5 web:hover:bg-white/10')}>
      {!!icon && <Icon as={icon} size={20} color="#fff" />}
      <View className="flex-1 gap-1">
        <Text className="font-medium text-white">{title}</Text>
        {!!description && <Text className="text-sm leading-5 text-white/60" numberOfLines={3}>{description}</Text>}
        {children}
      </View>
      <View className={cn('h-5 w-5 items-center justify-center rounded-full border', selected ? 'border-onb-glow bg-onb-glow' : 'border-white/30')}>
        {selected && <Icon as={Check} size={12} color="#07070c" />}
      </View>
    </Pressable>
  )
}

/** A row with an icon: what a step explains. */
export function Feature({ icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <View className="flex-row gap-3">
      <View className="h-9 w-9 items-center justify-center rounded-lg bg-white/10"><Icon as={icon} size={18} color="#fff" /></View>
      <View className="flex-1 gap-0.5">
        <Text className="font-medium text-white">{title}</Text>
        {!!text && <Text className="text-sm leading-5 text-white/60">{text}</Text>}
      </View>
    </View>
  )
}

/** A notification as it would show on the lock screen. */
export function Banner({ title, text }: { title: string; text: string }) {
  return (
    <View className="flex-row items-center gap-3 rounded-2xl border border-white/10 bg-white/10 p-3">
      <View className="h-8 w-8 items-center justify-center rounded-lg bg-primary"><Text className="text-sm font-bold text-white">A</Text></View>
      <View className="flex-1">
        <Text className="text-sm font-semibold text-white" numberOfLines={1}>{title}</Text>
        <Text className="text-sm text-white/60" numberOfLines={1}>{text}</Text>
      </View>
    </View>
  )
}

/** A small rounded chip, optionally toggled (labels) or glowing (status chips). */
export function Chip({ text, on = true, dot, onPress, testID }: { text: string; on?: boolean; dot?: string; onPress?: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} disabled={!onPress} onPress={() => { haptic('select'); onPress?.() }} accessibilityRole={onPress ? 'checkbox' : undefined} accessibilityState={onPress ? { checked: on } : undefined}
      className={cn('flex-row items-center gap-1.5 self-start rounded-full border px-3 py-1.5 web:transition-opacity', on ? 'border-white/20 bg-white/10' : 'border-white/10 opacity-40')}>
      {!!dot && <View className={cn('h-2 w-2 rounded-full', dot)} />}
      <Text className="text-sm text-white">{text}</Text>
    </Pressable>
  )
}

/** Cycles through `count` items every `ms` (the tour), until the user picks one. */
export function useCycle(count: number, ms = 2400) {
  const [i, setI] = useState(0)
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (held || reduceMotion) return
    const id = setInterval(() => setI((x) => (x + 1) % count), ms)
    return () => clearInterval(id)
  }, [held, count])
  return [i, (n: number) => { setHeld(true); setI(n) }] as const
}
