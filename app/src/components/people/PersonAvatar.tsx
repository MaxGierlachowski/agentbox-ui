// A person as a circle with their initials and color. The letters keep the text color, so they are readable on each of
// the nine colors, light and dark.
import { View } from 'react-native'
import type { PersonColor } from '@shared/rights'
import { Text } from '@/components/ui/text'
import { initials } from '@/lib/initials'
import type { Person } from '@/lib/people'
import { cn } from '@/lib/utils'

const TINT: Record<PersonColor, string> = {
  gray: 'border-label-gray bg-label-gray/20', red: 'border-label-red bg-label-red/20', orange: 'border-label-orange bg-label-orange/20',
  amber: 'border-label-amber bg-label-amber/20', green: 'border-label-green bg-label-green/20', teal: 'border-label-teal bg-label-teal/20',
  blue: 'border-label-blue bg-label-blue/20', violet: 'border-label-violet bg-label-violet/20', pink: 'border-label-pink bg-label-pink/20',
}

/** `label`: what a screen reader says and the pointer shows; '' where the name stands next to it. */
export function PersonAvatar({ person, size = 20, label = person.name, testID }: { person: Pick<Person, 'name' | 'color'>; size?: number; label?: string; testID?: string }) {
  return (
    <View
      style={{ width: size, height: size }}
      className={cn('shrink-0 items-center justify-center rounded-full border', TINT[person.color])}
      testID={testID}
      {...(label ? { accessibilityRole: 'image' as const, accessibilityLabel: label, dataSet: { tip: label } } : { 'aria-hidden': true })}
    >
      <Text style={{ fontSize: Math.round(size * 0.42), lineHeight: Math.round(size * 0.6) }} className="font-semibold text-foreground" aria-hidden>{initials(person.name)}</Text>
    </View>
  )
}
