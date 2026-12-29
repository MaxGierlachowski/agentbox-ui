import { useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { Square, Volume2 } from 'lucide-react-native'
import { speechChunks, speechLanguage } from '@shared/speech'
import { readAnswer, type Playback } from '@/lib/read-aloud.web'
import { useHostSpeech } from '@/lib/car-mode'
import { t, lang } from '@/lib/i18n'
import { Button } from './ui/button'
import { Icon } from './ui/icon'
import { Text } from './ui/text'

const labels: Record<Playback, string> = {
  idle: t('Vorlesen'), playing: t('Vorlesen stoppen'), loading: t('Abbrechen'),
  blocked: t('Audio abspielen'), retry: t('Erneut versuchen'), unavailable: t('Keine Stimme verfügbar'),
}

export function ReadAloud({ session, message, text, long }: { session: string; message?: number; text: string; long: boolean }) {
  const host = useHostSpeech()
  const [state, setState] = useState<Playback>('idle')
  const reading = useRef<ReturnType<typeof readAnswer> | null>(null)
  const parts = useMemo(() => speechChunks(text), [text])
  useEffect(() => () => reading.current?.cancel(), [session, message, text, host])
  if (!parts.length) return null
  const playing = state === 'playing' || state === 'loading'
  const toggle = () => {
    if (playing) reading.current?.cancel()
    else if (state === 'blocked') reading.current?.resume?.()
    else reading.current = readAnswer(session, message, parts, speechLanguage(parts.join(' '), lang), host, setState)
  }
  return (
    <View {...(long ? { dataSet: { readLong: '' } } as object : {})} className="py-2">
      <Button className="w-56 max-w-full" variant="outline" onPress={toggle}>
        <Icon as={playing ? Square : Volume2} /><Text className="shrink">{labels[state]}</Text>
      </Button>
    </View>
  )
}
