import { Pressable, View } from 'react-native'
import { Text } from './text'
import { cn } from '@/lib/utils'
import { usePresentation } from '@/components/ui/presentation'
import { haptic } from '@/lib/haptics'
import { isWebDesktop as D } from '@/lib/web-input'

/** A row of toggle buttons (the web UI's outline ToggleGroup). On touch screens 14 px: filters sit several in a row. */
export function Segmented<T extends string>({ value, options, onChange, grow, fit }: { value: T; options: { id: T; label: string; testID?: string }[]; onChange: (v: T) => void; grow?: boolean; fit?: boolean }) {
  const layout = usePresentation()
  // fit (and every group that does not fill its row): segments as wide as their label plus an equal share of the rest (long labels on a phone).
  // fit on a phone: never wider than its row; when the labels do not fit side by side, the long ones take two lines.
  const wrap = fit && !D
  return (
    <View className={cn('flex-row rounded-lg border border-border', grow && 'flex-1', wrap && 'max-w-full')} accessibilityRole="tablist">
      {options.map((o, i) => (
        <Pressable key={o.id} testID={o.testID} onPress={() => { haptic('select'); onChange(o.id) }} accessibilityRole="tab" accessibilityState={{ selected: value === o.id }} aria-selected={value === o.id}
          className={cn('items-center justify-center web:transition-colors', layout.compact ? 'h-7 px-2.5' : wrap ? 'min-h-11 min-w-0 shrink grow px-2 py-1' : !grow ? 'min-h-11 grow px-2' : 'min-h-11 flex-1 px-2', i > 0 && 'border-l border-border', i === 0 && 'rounded-l-[7px]', i === options.length - 1 && 'rounded-r-[7px]', value === o.id ? 'bg-muted' : 'web:hover:bg-muted/50')}>
          <Text className={cn(D ? 'text-xs' : 'text-[14px]', wrap && 'text-center', value === o.id ? 'font-medium' : 'text-muted-foreground')} numberOfLines={wrap ? 2 : 1}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  )
}
