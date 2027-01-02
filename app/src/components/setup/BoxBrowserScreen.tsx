// The box's own Chrome in the phone app (ADR 0059): its page /browser/ in a full-screen WebView, through a proxy on
// 127.0.0.1 inside the iroh client (modules/expo-iroh/rust/src/browser.rs). The page is remote content: no bridge to the
// app (no onMessage, nothing injected), no windows, no files, a cookie jar of its own that ends with the screen, and no
// navigation away from the proxy's origin. While it shows the owner has control; it goes back when the screen closes,
// after a minute in the background, and when another account opens or the owner signs out (lib/transport.ts).
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, BackHandler, View } from 'react-native'
import { router } from 'expo-router'
import { WebView } from 'react-native-webview'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { RotateCw, X } from 'lucide-react-native'
import { useBotName } from '@/components/settings/SystemBotSection'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useBox } from '@/lib/box-api'
import { BACKGROUND_MS, holdControl, stateForStatus, type BrowserState } from '@/lib/box-browser'
import { currentTarget } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { closeBoxBrowser, onBoxBrowserEnd, startBoxBrowser } from '@/lib/transport'
import { Cover } from './BoxBrowserCover'

/** False once the app has been in the background for a while; true again when it is back. */
function useForeground(graceMs: number) {
  const [active, setActive] = useState(true)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const sub = AppState.addEventListener('change', (next) => {
      clearTimeout(timer)
      if (next === 'active') setActive(true)
      else timer = setTimeout(() => setActive(false), graceMs)
    })
    return () => { clearTimeout(timer); sub.remove() }
  }, [graceMs])
  return active
}

const close = () => { if (router.canGoBack()) router.back(); else router.replace('/') }
/** The proxy's origin (React Native's URL has no `origin`). */
const originOf = (url: string) => /^http:\/\/127\.0\.0\.1:\d+/.exec(url)?.[0] ?? ''
const irohTarget = () => {
  const target = currentTarget()
  return target && target.kind !== 'http' && target.kind !== 'origin' ? target : null
}

export function BoxBrowserScreen() {
  const bot = useBotName()
  const insets = useSafeAreaInsets()
  const active = useForeground(BACKGROUND_MS)
  const { data: status, reload } = useBox<{ running: boolean }>('browser/status')
  const [url, setUrl] = useState<string | null>(null)
  const [state, setState] = useState<BrowserState>('starting')
  const [attempt, setAttempt] = useState(0)
  const reachable = !!irohTarget()
  const origin = url ? originOf(url) : ''
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  // The proxy and control, for as long as the screen shows and the app is in use.
  useEffect(() => {
    const target = irohTarget()
    if (!active || !target) return
    let gone = false
    startBoxBrowser(target).then((entry) => {
      // Closed before it was up. (A new attempt replaces it by itself.)
      if (gone) { if (!mounted.current) closeBoxBrowser(); return }
      setUrl(entry)
    }, () => { if (!gone) setState('offline') })
    const release = holdControl(() => { if (!gone) setState('forbidden') })
    return () => { gone = true; release(); closeBoxBrowser(); setUrl(null); setState('starting') }
  }, [active, attempt])

  // Another account opened, or the owner signed out: the box's browser is not theirs to show.
  useEffect(() => onBoxBrowserEnd(() => { if (router.canGoBack()) router.back() }), [])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true })
    return () => sub.remove()
  }, [])

  const retry = useCallback(() => { reload(); setAttempt((a) => a + 1) }, [reload])
  const shown: BrowserState = !reachable ? 'offline' : status && !status.running ? 'stopped' : state

  return (
    <View className="flex-1 bg-zinc-950" testID="box-browser-screen">
      <View className="flex-row items-center gap-2 border-b border-white/10 px-2 pb-2" style={{ paddingTop: insets.top + 6, paddingLeft: insets.left + 8, paddingRight: insets.right + 8 }}>
        <Button variant="ghost" size="sm" onPress={close} accessibilityLabel={t('Fertig')} testID="box-browser-done">
          <Icon as={X} size={18} color="#fff" /><Text className="text-white">{t('Fertig')}</Text>
        </Button>
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-sm font-medium text-white">{t('Browser deiner Agentbox')}</Text>
          <Text numberOfLines={1} className="text-xs text-white/60">{t('{name} wartet, solange du den Browser benutzt.', { name: bot })}</Text>
        </View>
        <Button variant="ghost" size="icon" onPress={retry} accessibilityLabel={t('Neu laden')} testID="box-browser-reload">
          <Icon as={RotateCw} size={18} color="#fff" />
        </Button>
      </View>
      <View className="flex-1" style={{ paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}>
        {!!url && (
          <WebView
            key={url}
            testID="box-browser-page"
            source={{ uri: url }}
            originWhitelist={[origin]}
            onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || r.url === 'about:srcdoc' || r.url.startsWith(`${origin}/`)}
            onLoadEnd={() => setState((s) => (s === 'starting' ? 'ready' : s))}
            onHttpError={(e) => setState(stateForStatus(e.nativeEvent.statusCode))}
            onError={() => setState('lost')}
            onRenderProcessGone={() => setState('lost')}
            onContentProcessDidTerminate={() => setState('lost')}
            javaScriptEnabled
            domStorageEnabled
            incognito
            cacheEnabled={false}
            sharedCookiesEnabled={false}
            thirdPartyCookiesEnabled={false}
            javaScriptCanOpenWindowsAutomatically={false}
            setSupportMultipleWindows={false}
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            allowsLinkPreview={false}
            allowsBackForwardNavigationGestures={false}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction
            geolocationEnabled={false}
            // An array: Android hands the prop as it is to the New Architecture's parser, which reads an array and
            // crashes the app on a string (SIGSEGV on the JS thread). iOS wraps a string itself.
            dataDetectorTypes={['none']}
            mixedContentMode="never"
            keyboardDisplayRequiresUserAction={false}
            hideKeyboardAccessoryView
            overScrollMode="never"
            bounces={false}
            style={{ flex: 1, backgroundColor: '#09090b' }}
          />
        )}
        {shown !== 'ready' && <Cover state={shown} onRetry={retry} onClose={close} />}
      </View>
    </View>
  )
}
