// The small parts the setup's steps share.
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useColorScheme } from 'nativewind'
import Svg, { Path } from 'react-native-svg'
import { Check, Circle, CircleAlert, type LucideIcon } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { THEME } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { BRANDS } from './brands'

/** A step's widget: the same in the chat with Ace, on a card's page and in the settings. */
export type StepProps = {
  /** The box confirmed it, and the owner goes on. */
  onDone: () => void
  /** Shows "Later" (not in the settings). */
  onLater?: () => void
  /** The main button where it is not "Continue", e.g. "Save" in the settings. */
  action?: string
  /** In the talk with Ace: what takes the box a while goes on behind the owner's back. */
  inChat?: boolean
}

export const RISE = 'web:animate-in web:fade-in-0 web:slide-in-from-bottom-2 web:duration-300 motion-reduce:web:animate-none'
export const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

export function Foot({ action, onPress, onLater, disabled, busy, hint, testID = 'step-action' }: { action: string; onPress: () => void; onLater?: () => void; disabled?: boolean; busy?: boolean; hint?: string; testID?: string }) {
  return (
    <View className="flex-row flex-wrap items-center gap-2 pt-1">
      <Button onPress={onPress} disabled={disabled || busy} testID={testID}>{busy && <Spinner tone="primary-foreground" />}<Text>{action}</Text></Button>
      {onLater && <Later onPress={onLater} />}
      {!!hint && <Text className="shrink text-xs text-muted-foreground">{hint}</Text>}
    </View>
  )
}
export const Later = ({ onPress }: { onPress: () => void }) => (
  <Button variant="ghost" onPress={onPress} testID="step-later"><Text className="text-muted-foreground">{t('Später@@setup')}</Text></Button>
)

/** Something went wrong, said once, with the way on. */
export function Problem({ text, action, onPress }: { text: string; action?: string; onPress?: () => void }) {
  return (
    <View role="alert">
      <Notice tone="danger" icon={CircleAlert} title={text} testID="step-problem">
        {action && onPress ? <Button size="sm" variant="outline" className="self-start" onPress={onPress} testID="step-retry"><Text>{action}</Text></Button> : null}
      </Notice>
    </View>
  )
}
export const Loading = ({ text }: { text?: string }) => (
  <View className="min-h-16 flex-row items-center gap-3" role="status"><Spinner />{!!text && <Text className="flex-1 text-sm text-muted-foreground">{text}</Text>}</View>
)

/** What happens on the box, line by line: a check for what it confirmed, a spinner for what it does now (`state` where it can also wait or fail). */
export function Progress({ lines }: { lines: { text: string; done: boolean; state?: 'waiting' | 'running' | 'done' | 'failed' }[] }) {
  return (
    <View className="gap-2.5 py-1" accessibilityLiveRegion="polite" testID="step-progress">
      {lines.map((l) => (
        <View key={l.text} className={cn('flex-row items-center gap-2.5', RISE)}>
          <View className="w-5 items-center">{l.done ? <Icon as={Check} size={16} tone="success" /> : l.state === 'waiting' ? <Icon as={Circle} size={14} tone="muted-foreground" /> : l.state === 'failed' ? <Icon as={CircleAlert} size={16} tone="destructive" /> : <Spinner />}</View>
          <Text className={cn('flex-1 text-sm', l.done && 'text-muted-foreground')}>{l.text}</Text>
        </View>
      ))}
    </View>
  )
}

export function Title({ title, note }: { title: string; note?: string | null }) {
  return (
    <View className="min-w-0 flex-1 gap-0.5">
      <Text className="text-touch font-medium">{title}</Text>
      {!!note && <Text className="text-xs leading-4 text-muted-foreground" numberOfLines={3}>{note}</Text>}
    </View>
  )
}
export const ROW = 'min-h-14 flex-row items-center gap-3 rounded-xl border px-3 py-2.5'

/** A row to tick. */
export function Pick({ on, onPress, title, note, disabled, testID }: { on: boolean; onPress: () => void; title: string; note?: string | null; disabled?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled }} aria-checked={on} accessibilityLabel={title}
      onPress={() => { haptic('select'); onPress() }}
      className={cn(ROW, 'web:transition-colors', on ? 'border-primary/60 bg-primary/10' : 'border-border bg-background', disabled && 'opacity-60')}>
      <View className={cn('h-5 w-5 items-center justify-center rounded-md border', on ? 'border-primary bg-primary' : 'border-muted-foreground/50')}>{on && <Icon as={Check} size={13} strokeWidth={3} tone="primary-foreground" />}</View>
      <Title title={title} note={note} />
    </Pressable>
  )
}

/** A choice of one, as a pill. */
/** One answer of several; `multi` where more than one can be right. */
export function Chip({ on, onPress, label, multi, testID }: { on: boolean; onPress: () => void; label: string; multi?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }} aria-checked={on} onPress={() => { haptic('select'); onPress() }}
      className={cn('min-h-11 justify-center rounded-full border px-4 web:transition-colors', on ? 'border-primary bg-primary/15' : 'border-border bg-background web:hover:bg-muted')}>
      <Text className="text-sm font-medium">{label}</Text>
    </Pressable>
  )
}

/** A service's own mark, or an icon where there is none. */
export function Mark({ brand, icon, size = 36 }: { brand?: string; icon: LucideIcon; size?: number }) {
  const { colorScheme } = useColorScheme()
  const path = brand && BRANDS[brand]
  return (
    <View className="items-center justify-center rounded-lg border border-border bg-muted" style={{ width: size, height: size }} aria-hidden>
      {path ? <Svg width={size / 2} height={size / 2} viewBox="0 0 24 24"><Path d={path} fill={brand === 'claude' ? '#D97757' : THEME[colorScheme === 'dark' ? 'dark' : 'light'].foreground} /></Svg> : <Icon as={icon} size={size / 2} />}
    </View>
  )
}
