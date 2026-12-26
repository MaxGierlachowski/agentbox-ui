// The setup chat's messages: Ace with his sphere, the owner's own words, and a step that is behind as one line.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Platform, View } from 'react-native'
import { Check, Clock } from 'lucide-react-native'
import { AceSphere } from '@/components/ace/AceSphere'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { RISE } from './kit'

export function AceSays({ waiting, children }: { waiting?: boolean; children?: ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <View className="w-7" {...(waiting ? { role: 'status', accessibilityLabel: t('Ace schreibt') } : {})}><AceSphere size={28} waiting={waiting} /></View>
      <View className="min-w-0 flex-1 gap-3 pt-0.5">{children}</View>
    </View>
  )
}

const plain = (text: string) => text.replaceAll('**', '')
/** Tells a screen reader a new message once; the text itself appears word by word. */
export function Announce({ text }: { text: string }) {
  useEffect(() => { if (Platform.OS !== 'web' && text) AccessibilityInfo.announceForAccessibility(plain(text)) }, [text])
  return Platform.OS === 'web' ? <Text className="sr-only" role="log" accessibilityLiveRegion="polite" testID="chat-announce">{plain(text)}</Text> : null
}

/** A message of Ace; a new one (`live`) appears word by word. */
export function Say({ text, live, onDone }: { text: string; live?: boolean; onDone?: () => void }) {
  const words = text.split(/(\s+)/)
  const [shown, setShown] = useState(live ? 0 : words.length)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (!live) return
    let timer: ReturnType<typeof setInterval>
    let gone = false
    const end = () => { setShown(words.length); done.current?.() }
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduced) => {
      if (gone) return
      if (reduced) { end(); return }
      let n = 0
      timer = setInterval(() => { n += 2; setShown(n); if (n >= words.length) { clearInterval(timer); end() } }, 34)
    })
    return () => { gone = true; clearInterval(timer) }
  }, [text])
  const typing = shown < words.length
  return <Text className="text-touch leading-relaxed" aria-hidden={typing} selectable>{words.slice(0, shown).join('').split('**').map((part, i) => (i % 2 ? <Text key={i} className="text-touch font-semibold">{part}</Text> : part))}</Text>
}

export const Mine = ({ text }: { text: string }) => (
  <View className={cn('max-w-[85%] self-end rounded-2xl rounded-br-md bg-secondary px-4 py-2.5', RISE)}><Text className="text-touch" selectable>{text}</Text></View>
)

/** `short`: the same where the step's name stands above it. */
export type Behind = { ok: boolean; busy?: boolean; text: string; short?: string }
export const BehindIcon = ({ ok, busy }: Behind) => (busy ? <Spinner /> : <Icon as={ok ? Check : Clock} size={16} tone={ok ? 'success' : 'muted-foreground'} />)

export function DoneRow({ id, name, state, onChange }: { id: string; name: string; state: Behind; onChange?: () => void }) {
  const action = state.ok || state.busy ? t('Ändern') : t('Jetzt machen')
  return (
    <View className="min-h-12 flex-row items-center gap-2.5 rounded-xl border border-border bg-card py-1 pl-3 pr-1" testID={`chat-done-${id}`}>
      <BehindIcon {...state} />
      <Text className={cn('flex-1 text-sm', !state.ok && 'text-muted-foreground')} numberOfLines={2}>{state.text}</Text>
      {onChange && <Button size="sm" variant="ghost" onPress={onChange} accessibilityLabel={`${name}: ${action}`} testID={`chat-change-${id}`}><Text className="text-primary">{action}</Text></Button>}
    </View>
  )
}
