// react-native-reusables pattern: parents (Button, Badge) set the text style for their children.
import { useCarMode } from '@/lib/car-mode'
import * as React from 'react'
import { Text as RNText } from 'react-native'
import { cn } from '@/lib/utils'

export const TextClassContext = React.createContext<string | undefined>(undefined)
// Text inside Text is a span: it inherits size, colour and font from the outer text and only adds its own classes.
const NestedText = React.createContext(false)

export function Text({ className, children, ...props }: React.ComponentProps<typeof RNText> & { className?: string }) {
  const car = useCarMode()
  const inherited = React.useContext(TextClassContext)
  const nested = React.useContext(NestedText)
  if (nested) return <RNText className={className} {...props}>{children}</RNText>
  // Geist on web / desktop, unless the text asks for monospace (a variant class would win over font-mono).
  const mono = className?.includes('font-mono')
  const classes = cn('text-base text-foreground', !mono && 'web:font-sans', inherited, className)
  const size = !car ? undefined : /\btext-(meta|xs|label|\[1[012])/.test(classes) ? 'text-base leading-6' :
    /\btext-(xl|2xl|3xl|title|\[2)/.test(classes) ? 'leading-tight' : 'text-lg leading-6'
  return (
    <RNText className={size ? cn(classes, size) : classes} {...props}>
      <NestedText.Provider value>{children}</NestedText.Provider>
    </RNText>
  )
}
