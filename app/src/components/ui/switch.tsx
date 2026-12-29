import { useCarMode } from '@/lib/car-mode'
import { useContext } from 'react'
import { Pressable, View } from 'react-native'
import { RowLabel } from './row-label'
import { cn } from '@/lib/utils'
import { haptic } from '@/lib/haptics'
import { shadow } from '@/lib/shadow'

/** The web UI's switch (shadcn): 32 × 18 track, primary when on. */
export function Switch({ value, onValueChange, accessibilityLabel, disabled, testID }: { value: boolean; onValueChange: (v: boolean) => void; accessibilityLabel?: string; disabled?: boolean; testID?: string }) {
  const car = useCarMode()
  const rowLabel = useContext(RowLabel)
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }} aria-checked={value}
      accessibilityLabel={accessibilityLabel ?? rowLabel}
      disabled={disabled}
      hitSlop={8}
      onPress={() => { haptic('select'); onValueChange(!value) }}
      className={cn('h-[18px] w-8 justify-center rounded-full px-0.5 web:transition-colors', value ? 'bg-primary' : 'bg-input dark:bg-input/80', disabled && 'opacity-50', car && 'h-[60px] w-[60px] bg-transparent dark:bg-transparent')}
    >
      {car && <View className={cn('absolute inset-x-0 h-8 rounded-full', value ? 'bg-primary' : 'bg-input')} />}
      <View className={cn('h-[14px] w-[14px] rounded-full bg-background web:transition-transform', value && 'translate-x-[14px] dark:bg-primary-foreground', car && 'h-7 w-7', car && value && 'translate-x-7')} style={shadow('sm')} />
    </Pressable>
  )
}
