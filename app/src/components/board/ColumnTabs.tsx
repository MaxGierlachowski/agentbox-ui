// The board's column tabs over its pager (phone): equal segments, a pill that follows the finger while
// swiping (driven natively by the pager's scroll position), a tap jumps to the column. Counts per column, and
// an amber dot when a card in it waits for an answer. Used by the board and by plugin boards on the board's columns.
import { usePresentation } from '@/components/ui/presentation'
import { useState } from 'react'
import { Animated, Pressable, View } from 'react-native'
import { useColorScheme } from 'nativewind'
import { Text } from '@/components/ui/text'
import { THEME } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { usePage } from '@/components/ui/page'
import { isWebDesktop as D } from '@/lib/web-input'

export type TabColumn = { id: string; label: string; dot: string }

export function ColumnTabs({ columns, counts, pending, page, progress, onPick }: { columns: TabColumn[]; counts: Record<string, number>; pending: Record<string, boolean>; page: number; progress: Animated.AnimatedInterpolation<number> | Animated.Value; onPick: (i: number) => void }) {
  const [width, setWidth] = useState(0)
  const layout = usePresentation()
  const seg = (width + layout.tabGap) / columns.length
  const { colorScheme } = useColorScheme()
  const { pad } = usePage()
  return (
    // The web UI's segment: a muted pill behind the current column, here following the finger while swiping.
    // Touch: the pills' outer edges on the page's edge (PHONE_EDGE), like the cards below.
    <View className={cn('border-b border-border py-1.5', D && 'px-2')} style={D ? undefined : { paddingHorizontal: pad }}>
      {/* The pill fills the row of tabs (top 0 to bottom 0), so the bar's padding is the same above and
          below it. Fixed dp did not match on native, where NativeWind's rem is 14 (h-12 = 42 dp). */}
      <View className="flex-row" accessibilityRole="tablist" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {seg > 0 && (
          // Plain styles: NativeWind classes do not reach an Animated.View on the web.
          <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 8, backgroundColor: THEME[colorScheme === 'dark' ? 'dark' : 'light'].muted, width: seg - layout.tabGap, transform: [{ translateX: Animated.multiply(progress, seg) }] }} />
        )}
        {columns.map((c, i) => {
          const on = i === page
          return (
            <Pressable key={c.id} onPress={() => onPick(i)} className={cn('h-12 flex-1 flex-row items-center justify-center gap-1.5', width < layout.stackTabsBelow && 'flex-col gap-0')} accessibilityRole="tab" accessibilityState={{ selected: on }} aria-selected={on} accessibilityLabel={`${c.label} ${counts[c.id] ?? 0}`}>
              {width >= layout.stackTabsBelow && <View className={cn('h-2 w-2 rounded-full', pending[c.id] ? 'bg-warning' : c.dot)} />}
              <Text className={cn('text-[13.5px] font-medium', on ? 'text-foreground' : 'text-muted-foreground', width < layout.stackTabsBelow && 'text-xs')} numberOfLines={1}>{c.label.replace(' Task', '')}</Text>
              <Text className={cn('text-dense tabular-nums', on ? 'text-foreground/70' : 'text-muted-foreground')}>{counts[c.id] ?? 0}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}
