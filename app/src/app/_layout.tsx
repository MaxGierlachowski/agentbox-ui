import '../global.css'
import { useEffect } from 'react'
import { LogBox, Platform, View } from 'react-native'
import { Stack, router, DarkTheme, DefaultTheme, ThemeProvider, type ErrorBoundaryProps } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import * as SystemUI from 'expo-system-ui'
import { useColorScheme } from 'nativewind'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { PlatformShell } from '@/components/PlatformShell'
import { bootstrap, getState, openThread, pair, setTab, startDemo, toast, useStore } from '@/lib/store'
import { openAccount, openTarget, showNewChat } from '@/lib/nav'
import { loadAccounts } from '@/lib/connection'
import { parsePairingLink } from '@shared/pairing'
import { holdBoxLink } from '@/lib/box-link'
import { holdInvitation } from '@/lib/join'
import { serverHost } from '@/lib/signin'
import { setSharedDraft } from '@/lib/share'
import { afterTour } from '@/lib/tour'
import { onNavigateRequest, registerServiceWorker, takeStartLink } from '@/lib/pwa'
import { setupNotifications } from '@/lib/notify'
import { startKeepAlivePolicy } from '@/lib/keepalive'
import { watchSupportReplies } from '@/lib/support'
import { startAnalytics, useScreenViews } from '@/lib/analytics'
import { THEME } from '@/lib/theme'
import { applyTheme } from '@/lib/theme-mode'
import { NewVersionHint } from '@/components/NewVersionHint'
import { BackendVersionHint } from '@/components/BackendVersionHint'
import { BoxesHost } from '@/components/boxes/BoxesHost'
import { Toast } from '@/components/Toast'
import { MenuHost } from '@/components/MenuHost'
import { WriteRequestHost } from '@/components/WriteRequests'
import { SnoozeHost } from '@/components/snooze/Snooze'
import { SetupHost } from '@/components/setup/SetupCards'
import { ItemActionsHost } from '@/components/archive/Archive'
import { CardPeopleHost } from '@/components/people/CardPeople'
import { SuggestionSetupHost } from '@/components/chat/SuggestionPost'
import { ErrorView } from '@/components/ErrorBoundary'
import { BoxLinkHost } from '@/components/settings/boxes/BoxLinkHost'
import { CarLinkHost } from '@/components/CarLinkHost'
import { DeviceQuestion } from '@/components/signin/DeviceQuestion'
import { AnalyticsConsent } from '@/components/AnalyticsConsent'
import { AppUpdatePrompt } from '@/components/AppUpdatePrompt'

SplashScreen.preventAutoHideAsync()

// Store screenshots: a build with EXPO_PUBLIC_DEMO_TOUR=1 starts the demo by itself and shows board,
// a thread and the inbox, 8 s each (simulators cannot tap). Normal builds drop this code.
const DEMO_TOUR = process.env.EXPO_PUBLIC_DEMO_TOUR === '1'
async function demoTour() {
  await startDemo()
  router.replace('/')
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  await wait(8000)
  openThread('demo-site'); router.push('/thread/demo-site')
  await wait(8000)
  router.back(); setTab('inbox')
}
// Dev builds only: library deprecation warnings would cover the composer and tab bar.
if (__DEV__) LogBox.ignoreAllLogs(true)

/** A render error in a screen shows a message with a retry instead of an empty window (expo-router route boundary). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <ErrorView error={error} onRetry={retry} />
}

const navTheme = (dark: boolean) => {
  const c = THEME[dark ? 'dark' : 'light']
  const base = dark ? DarkTheme : DefaultTheme
  return { ...base, colors: { ...base.colors, background: c.background, card: c.background, text: c.foreground, border: c.border, primary: c.primary } }
}

// Web: what the URL asked for (pwa.web.ts). A pairing link pairs at once; a route (a push notification)
// and ?compose= wait until the app is connected.
const startLink = takeStartLink()
const pairFromLink = async (link: string) => {
  if (holdInvitation(link)) return router.replace('/join')
  if (holdBoxLink(link)) { // BoxLinkHost goes on
    router.replace('/') // else Expo Router writes the link with its key back into the address
    return getState().auth === 'unknown' ? bootstrap() : undefined
  }
  // The page for links says why it cannot be opened; a notice above the sign-in form would soon be gone.
  if (parsePairingLink(link)?.unknown) {
    router.replace({ pathname: '/pair', params: { unknown: '1' } }) // the link may hold a key: not into the address
    return getState().auth === 'unknown' ? bootstrap() : undefined
  }
  await pair(link).then(() => router.replace('/')).catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'))
}
/** An own agentbox's domain leads here: into its account, or to the sign-in page with the address filled in. */
async function signInAt(server: string, started?: Promise<unknown>) {
  const accounts = await loadAccounts()
  const known = accounts.find((a) => a.server === serverHost(server))
  if (known) { await started; await openAccount(known.id) } else router.replace({ pathname: '/signin', params: { server, ...(accounts.length && { add: '1' }) } })
}
// Expo Router keeps a URL's hash as a route param and writes it back: the route starts from a clean '/'.
const openRoute = (route: string) => { if (Platform.OS === 'web') router.replace('/'); openTarget(route) }

export default function RootLayout() {
  const { colorScheme } = useColorScheme()
  const dark = colorScheme === 'dark'
  const auth = useStore((s) => s.auth)
  useEffect(() => {
    AsyncStorage.getItem('hk_theme').then((v) => applyTheme(v === 'light' || v === 'dark' ? v : 'system'))
    if (DEMO_TOUR) demoTour()
    else if (startLink.pairLink) pairFromLink(startLink.pairLink)
    else {
      const started = bootstrap()
      if (startLink.server) void signInAt(startLink.server, started)
    }
    setupNotifications(false).catch(() => {})
    startKeepAlivePolicy()
    registerServiceWorker()
    return onNavigateRequest(openRoute, pairFromLink, signInAt)
  }, [])
  useEffect(watchSupportReplies, [])
  // Store app only, and only after the user agreed (lib/analytics.ts).
  useEffect(startAnalytics, [])
  useScreenViews()
  useEffect(() => { if (auth !== 'unknown') SplashScreen.hideAsync() }, [auth])
  useEffect(() => {
    if (auth !== 'ok') return
    if (startLink.route) { openRoute(startLink.route); startLink.route = null }
    const { compose } = startLink
    startLink.compose = null
    if (compose) afterTour(() => { setSharedDraft({ text: compose, imageUri: null }); showNewChat() })
  }, [auth])
  // Window background behind the edge-to-edge system bars = the page background of the theme.
  useEffect(() => { SystemUI.setBackgroundColorAsync(THEME[dark ? 'dark' : 'light'].background).catch(() => {}) }, [dark])

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PlatformShell>
          <ThemeProvider value={navTheme(dark)}>
            <View className="flex-1 bg-background">
              <StatusBar style={dark ? 'light' : 'dark'} />
              {/* Android: ios_from_right runs 200 ms (config_shortAnimTime) where slide_from_right takes
                  400 ms; fade_from_bottom 210 ms instead of 400. iOS: 250 ms, swipe back from anywhere. */}
              <Stack screenOptions={{ headerShown: false, animation: 'ios_from_right', animationDuration: 250, gestureEnabled: true, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: THEME[dark ? 'dark' : 'light'].background } }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="signin" options={{ animation: 'fade' }} />
                <Stack.Screen name="join" options={{ animation: 'fade', gestureEnabled: false }} />
                <Stack.Screen name="pair" options={{ animation: 'fade' }} />
                <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'fade_from_bottom' }} />
                {/* Not 'modal': iOS makes that a page sheet, which KeyboardAvoider cannot measure (see there). */}
                <Stack.Screen name="new" options={{ presentation: 'fullScreenModal', animation: 'fade_from_bottom' }} />
                <Stack.Screen name="thread/[id]" />
                <Stack.Screen name="settings/index" />
                <Stack.Screen name="settings/plugins/[id]" />
                <Stack.Screen name="support" />
                <Stack.Screen name="search" options={{ animation: 'fade' }} />
                <Stack.Screen name="question/[id]" />
                <Stack.Screen name="agents/[id]" />
                <Stack.Screen name="artifacts/[id]" />
                <Stack.Screen name="plugin/[id]/[item]" />
                <Stack.Screen name="plugins/[id]" />
                <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
                <Stack.Screen name="setup" options={{ animation: 'fade', gestureEnabled: false }} />
                <Stack.Screen name="demo" options={{ animation: 'none' }} />
                {/* A swipe belongs to the box's screen: "Done" and Android's back close it. */}
                <Stack.Screen name="box-browser" options={{ presentation: 'fullScreenModal', animation: 'fade_from_bottom', gestureEnabled: false }} />
              </Stack>
              <SnoozeHost />
              {/* Here, not on the home screen: the tablet's tabs and its settings screens open menus too. */}
              <MenuHost />
              <ItemActionsHost />
              <CardPeopleHost />
              <SuggestionSetupHost />
              <SetupHost />
              <BoxesHost />
              <WriteRequestHost />
              <DeviceQuestion />
              <BoxLinkHost />
              <CarLinkHost />
              <Toast />
              <NewVersionHint />
              <BackendVersionHint />
              <AnalyticsConsent />
              <AppUpdatePrompt />
            </View>
          </ThemeProvider>
        </PlatformShell>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
