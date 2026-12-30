// The setup chat's messages: Ace with his sphere, the owner's own words, and a step that is behind as one line.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Platform, View } from 'react-native'
import { Check, CircleAlert, Clock } from 'lucide-react-native'
import { AceSphere } from '@/components/ace/AceSphere'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { useChatText } from '@/lib/chat-size'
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
  const chat = useChatText({ leading: 1.6 })
  const typing = shown < words.length
  return <Text style={chat} aria-hidden={typing} selectable>{words.slice(0, shown).join('').split('**').map((part, i) => (i % 2 ? <Text key={i} className="font-semibold">{part}</Text> : part))}</Text>
}

export const Mine = ({ text }: { text: string }) => (
  <View className={cn('max-w-[85%] self-end rounded-2xl rounded-br-md bg-secondary px-4 py-2.5', RISE)}><Text style={useChatText()} selectable>{text}</Text></View>
)

/** `short`: the same where the step's name stands above it. */
export type Behind = {
  ok: boolean; busy?: boolean; text: string; short?: string
  /** Went wrong; `retry` does the same again, without it the step itself has to be opened. */
  failed?: boolean; retry?: () => void
}
export const BehindIcon = ({ ok, busy, failed }: Behind) => (busy ? <Spinner /> : <Icon as={ok ? Check : failed ? CircleAlert : Clock} size={16} tone={ok ? 'success' : failed ? 'destructive' : 'muted-foreground'} />)

export function DoneRow({ id, name, state, onChange }: { id: string; name: string; state: Behind; onChange?: () => void }) {
  const action = state.retry ? t('Nochmal versuchen') : state.failed ? t('Beheben') : state.ok || state.busy ? t('Ändern') : t('Jetzt machen')
  return (
    <View className="min-h-12 flex-row items-center gap-2.5 rounded-xl border border-border bg-card py-1 pl-3 pr-1" {...(state.failed ? { role: 'alert' as const } : {})} testID={`chat-done-${id}`}>
      <BehindIcon {...state} />
      <Text className={cn('flex-1 text-sm', !state.ok && !state.failed && 'text-muted-foreground')} numberOfLines={state.failed ? 4 : 2}>{state.text}</Text>
      {onChange && <Button size="sm" variant="ghost" onPress={state.retry ?? onChange} accessibilityLabel={`${name}: ${action}`} testID={`chat-change-${id}`}><Text className="text-primary">{action}</Text></Button>}
    </View>
  )
}
