// Web variant of Pager.tsx: a horizontal scroller with CSS scroll snap, so a trackpad swipe or a
// touch swipe moves between columns with the browser's own physics. Same props and handle.
import { forwardRef, useImperativeHandle, useRef, type ReactNode } from 'react'
import { Animated, ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native'
import type { PagerHandle } from './Pager'

export type { PagerHandle }
type Props = { initialPage: number; position: Animated.Value; offset: Animated.Value; onPageSelected: (i: number) => void; children: ReactNode[] }

export const Pager = forwardRef<PagerHandle, Props>(function Pager({ initialPage, position, offset, onPageSelected, children }, ref) {
  const scroller = useRef<ScrollViewInstance>(null)
  const width = useRef(useWindowDimensions().width)
  const page = useRef(initialPage)
  // Where the pager is heading: a layout pass must not undo a tap on a tab. Before the first one (a slow phone) a tap
  // only sets the goal: Chrome leaves the pager between two pages when a jump cuts into a running animation.
  const goal = useRef(initialPage)
  const laidOut = useRef(false)
  const go = (i: number, animated: boolean) => {
    goal.current = i
    // No scroll event follows when the scroller is already there.
    if (!animated) { position.setValue(i); offset.setValue(0) }
    if (laidOut.current) scroller.current?.scrollTo({ x: i * width.current, animated })
  }
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  useImperativeHandle(ref, () => ({
    setPage: (i) => go(i, true),
    setPageWithoutAnimation: (i) => go(i, false),
  }))
  const settled = (i: number) => {
    goal.current = i
    if (i !== page.current) { page.current = i; onPageSelected(i) }
  }
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x / (width.current || 1)
    position.setValue(Math.floor(x))
    offset.setValue(x - Math.floor(x))
    clearTimeout(settle.current)
    settle.current = setTimeout(() => settled(Math.round(x)), 80)
  }
  return (
    <ScrollView
      ref={scroller}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={onScroll}
      onLayout={(e) => {
        // Hidden below another page it has no width: a column drawn then would stay empty.
        if (!e.nativeEvent.layout.width) return
        width.current = e.nativeEvent.layout.width
        laidOut.current = true
        go(goal.current, false)
        // An early tap on the first tab: already there, so no scroll event reports it.
        if (goal.current === 0) settled(0)
      }}
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1 }}
    >
      {children.map((c, i) => <View key={i} style={{ width: width.current, flex: 1 }}>{c}</View>)}
    </ScrollView>
  )
})
