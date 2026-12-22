// Swipe to rate a post of Ace's (the system bot): right = 👍 useful, left = 👎 not useful, on a phone with the
// finger and on a desktop with the mouse held down. Feedback only: the post stays open and unanswered, and the notice
// after it offers undo (store.ts rateBotPost). The row follows the finger, the side it reveals says which rating a
// release gives; a short or vertical drag is no rating (the list scrolls as before).
//
// Layout and colours of the Animated.Views are plain styles, not classes (NativeWind does not style reanimated's
// Animated.View on react-native-web; see Lightbox.tsx).
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { ThumbsDown, ThumbsUp } from 'lucide-react-native'
import { Icon } from '@/components/ui/icon'
import { rateBotPost } from '@/lib/store'

/** How far a post has to be swiped (px) for a rating on release. */
export const SWIPE_RATE_PX = 72

let swipedAt = 0
/** A swipe just ended: the press that the release of a drag fires is no tap (it must not open the thread). */
export const justSwiped = () => Date.now() - swipedAt < 400

export function SwipeRate({ id, children, testID }: { id: string; children: ReactNode; testID?: string }) {
  const x = useSharedValue(0)
  const rate = (reaction: 'up' | 'down') => { swipedAt = Date.now(); void rateBotPost(id, reaction) }
  const ended = () => { swipedAt = Date.now() }
  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .onUpdate((e) => { x.value = e.translationX })
    .onEnd((e) => {
      if (e.translationX >= SWIPE_RATE_PX) runOnJS(rate)('up')
      else if (e.translationX <= -SWIPE_RATE_PX) runOnJS(rate)('down')
      else runOnJS(ended)()
    })
    .onFinalize(() => { x.value = withTiming(0, { duration: 160 }) })
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))
  const up = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, SWIPE_RATE_PX], [0, 1], 'clamp') }))
  const down = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [-SWIPE_RATE_PX, 0], [1, 0], 'clamp') }))
  return (
    <View style={styles.wrap} testID={testID}>
      <Animated.View pointerEvents="none" style={[styles.under, styles.left, up]}>
        <Icon as={ThumbsUp} size={20} tone="success" />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.under, styles.right, down]}>
        <Icon as={ThumbsDown} size={20} tone="destructive" />
      </Animated.View>
      {/* pan-y: a vertical drag that starts on a post still scrolls the feed (the browser keeps it). */}
      <GestureDetector gesture={pan} touchAction="pan-y">
        <Animated.View style={row}>{children}</Animated.View>
      </GestureDetector>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'relative', width: '100%' },
  under: { position: 'absolute', top: 0, bottom: 0, width: SWIPE_RATE_PX, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  left: { left: 0, backgroundColor: 'rgba(34, 197, 94, 0.14)' },
  right: { right: 0, backgroundColor: 'rgba(239, 68, 68, 0.14)' },
})
