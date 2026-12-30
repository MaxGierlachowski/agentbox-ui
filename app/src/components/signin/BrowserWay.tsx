// Signing in in the browser: the app shows four digits, the page in the browser asks for them, and the app fetches the
// answer. Needs nothing of the system, so it is the same on phones, on the Mac and in a browser tab.
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, AppState, View } from 'react-native'
import { uuid } from 'expo'
import { ExternalLink } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { finishInBrowser, SignInError, startInBrowser, type BrowserStart, type CloudAnswer, type Server } from '@/lib/signin'
import { thisDevice } from '@/lib/this-device'
import { Problem } from './parts'
import { signInProblem } from './reasons'

const ASK_MS = 2500

export function BrowserWay({ server, onDone }: { server: Server; onDone: (a: CloudAnswer) => void }) {
  const [request, setRequest] = useState<(BrowserStart & { verifier: string }) | null>(null)
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState('')

  const start = useCallback(async () => {
    setError(''); setRequest(null); setOpened(false)
    const verifier = uuid.v4() + uuid.v4()
    try { setRequest({ ...(await startInBrowser(server.host, await thisDevice(), verifier)), verifier }) } catch (e) { setError(signInProblem(e, server)) }
  }, [server])
  useEffect(() => { start() }, [start])

  useEffect(() => {
    if (!request) return
    let over = false
    let asking = false
    const ask = async () => {
      if (asking || over) return
      asking = true
      try {
        const answer = await finishInBrowser(server.host, request.id, request.verifier)
        if (answer && !over) { over = true; onDone(answer) }
      } catch (e) {
        // Without a connection for a moment (the phone was asleep): the next try counts.
        if (!over && !(e instanceof SignInError && e.reason === 'unreachable')) { over = true; setRequest(null); setError(signInProblem(e, server)) }
      }
      asking = false
    }
    const timer = setInterval(ask, ASK_MS)
    const back = AppState.addEventListener('change', (s) => { if (s === 'active') ask() })
    return () => { over = true; clearInterval(timer); back.remove() }
  }, [request, server])

  if (error) return <View className="gap-4"><Problem>{error}</Problem><Button size="lg" onPress={start} testID="signin-browser-again"><Text>{t('Neuen Code holen')}</Text></Button></View>
  if (!request) return <View className="h-32 items-center justify-center"><ActivityIndicator /></View>
  return (
    <View className="gap-6" testID="signin-browser">
      <View className="flex-row justify-center gap-2.5" accessible accessibilityLabel={t('Dein Code: {code}', { code: [...request.code].join(' ') })} testID="signin-code">
        {[...request.code].map((digit, i) => (
          <View key={i} className="h-16 w-14 items-center justify-center rounded-xl border border-border bg-muted/50"><Text className="text-3xl font-semibold">{digit}</Text></View>
        ))}
      </View>
      <Button size="lg" className="h-12" variant={opened ? 'outline' : 'default'} onPress={() => { setOpened(true); openExternal(request.url) }} testID="signin-browser-open">
        <Icon as={ExternalLink} size={18} tone={opened ? undefined : 'primary-foreground'} />
        <Text>{opened ? t('Browser noch einmal öffnen') : t('Browser öffnen')}</Text>
      </Button>
      {opened && <View className="flex-row items-center justify-center gap-2.5"><ActivityIndicator /><Text className="text-sm text-muted-foreground" role="status">{t('Warte auf deine Bestätigung im Browser …')}</Text></View>}
    </View>
  )
}
