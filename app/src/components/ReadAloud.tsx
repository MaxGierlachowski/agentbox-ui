import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { View } from 'react-native'
import { RotateCcw, Square, Volume2 } from 'lucide-react-native'
import { speechChunks, speechLanguage } from '@shared/speech'
import { readAnswer, useLocalLanguages } from '@/lib/read-aloud'
import { microphoneBusy, onMicrophoneChange, type Playback } from '@/lib/speech-audio'
import { confirm } from '@/lib/confirm'
import { useStore } from '@/lib/store'
import { usePresentation } from '@/components/ui/presentation'
import { t, lang } from '@/lib/i18n'
import { Button } from './ui/button'
import { Icon } from './ui/icon'
import { Text } from './ui/text'

const labels: Record<Playback, string> = {
  idle: t('Vorlesen'), playing: t('Vorlesen stoppen'), loading: t('Abbrechen'),
  blocked: t('Audio abspielen'), retry: t('Erneut versuchen'), unavailable: t('Keine Stimme verfügbar'),
}

// Timeline entries without a saved message id can still use a matching local voice.
export function ReadAloud({ session = '', message, text, children }: { session?: string; message?: number; text: string; children: ReactNode }) {
  const recording = useSyncExternalStore(onMicrophoneChange, microphoneBusy, microphoneBusy)
  const { readButton } = usePresentation()
  const voice = useStore((state) => state.voice)
  const hostAvailable = useStore((state) => state.gateway && state.speechAvailable)
  const local = useLocalLanguages().split(' ')
  const [state, setState] = useState<Playback>('idle')
  const reading = useRef<ReturnType<typeof readAnswer> | null>(null)
  const parts = useMemo(() => speechChunks(text), [text])
  const language = speechLanguage(parts.join(' '), lang)
  const matching = local.includes(language)
  const ask = voice === 'auto' && !matching
  const host = (voice === 'host' || ask) && hostAvailable && !!session && !!message && message > 0
  const enabled = parts.length > 0 && voice !== 'off' && (host || matching)
  useEffect(() => () => reading.current?.cancel(), [session, message, text, host, ask, enabled, readButton, recording])
  if (!enabled) return <>{children}</>
  const playing = state === 'playing' || state === 'loading'
  const toggle = async () => {
    if (playing) reading.current?.cancel()
    else if (state === 'blocked') reading.current?.resume?.()
    else {
      if (host && ask) {
        let cancelled = false
        reading.current = { cancel: () => { cancelled = true } }
        if (!await confirm(t('Mit der Agentbox vorlesen?'), t('Je nach Einstellung der Agentbox erhält ein Cloud-Dienst den Text.'), t('Vorlesen')) || cancelled) return
      }
      reading.current = readAnswer(session, message, parts, language, host, setState)
    }
  }
  const label = labels[state]
  const symbol = playing ? Square : state === 'retry' || state === 'unavailable' ? RotateCcw : Volume2
  if (readButton === 'icon') return (
    <>
      {children}
      <Button disabled={recording} size="icon" className="self-start" variant="ghost" accessibilityLabel={label} onPress={toggle}>
        <Icon as={symbol} size={16} tone="muted-foreground" />
      </Button>
    </>
  )
  const long = text.length > 360 || text.split('\n').length > 5
  const control = (
    <View {...(long ? { dataSet: { readLong: '' } } as object : {})} className="py-2">
      <Button disabled={recording} className="w-56 max-w-full" variant="outline" onPress={toggle}>
        <Icon as={symbol} /><Text className="shrink">{label}</Text>
      </Button>
    </View>
  )
  return <>{long && control}{children}{!long && control}</>
}
