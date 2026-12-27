// The connection dot next to the brand. Restarts of Ace (new tools, an update) and short breaks are normal: the dot
// stays as it is for a moment, and once it changes, words next to it say what is going on.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'

type State = 'ok' | 'restarting' | 'lost'
/** Shorter breaks are not worth a word. */
const SHOW_AFTER_MS = 3000
/** A restart takes seconds; after this it is something else. */
const TOO_LONG_MS = 90_000

export function ConnectionDot({ className }: { className?: string }) {
  const state = useStore((s): State => (!s.live ? 'lost' : s.gateway ? 'ok' : 'restarting'))
  // Without the box the banner below the header explains it (OfflineBanner).
  const banner = useStore((s) => s.auth === 'offline')
  const [shown, setShown] = useState<{ state: State; explain: boolean; long: boolean }>({ state, explain: false, long: false })
  useEffect(() => {
    if (state === 'ok') { setShown({ state, explain: false, long: false }); return }
    const timers = [
      setTimeout(() => setShown({ state, explain: true, long: false }), SHOW_AFTER_MS),
      setTimeout(() => setShown({ state, explain: true, long: true }), TOO_LONG_MS),
    ]
    return () => timers.forEach(clearTimeout)
  }, [state])
  const text = shown.state === 'ok' ? t('Live mit Agentbox verbunden')
    : shown.state === 'lost' ? t('Verbindet neu …')
      : shown.long ? t('Ace antwortet nicht') : t('Ace startet neu …')
  return (
    <>
      <View className={cn('shrink-0 rounded-full', className, shown.state === 'ok' ? 'bg-success' : shown.state === 'lost' ? 'bg-neutral' : 'bg-warning')} accessibilityRole="image" accessibilityLabel={text} testID="connection-dot" {...({ dataSet: { tip: text } } as object)} />
      {shown.explain && !banner && <Text className="shrink text-xs text-muted-foreground" numberOfLines={1} testID="connection-text">{text}</Text>}
    </>
  )
}
