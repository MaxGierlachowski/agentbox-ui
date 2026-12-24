// Product analytics of the store app (iOS, Android) through the developer's OpenPanel; docs/analytics.md lists every
// event. Opt-in: nothing leaves the phone before the user agrees (components/AnalyticsConsent.tsx asks once, Settings →
// About has the switch), and a no drops what was collected. Off in builds without EXPO_PUBLIC_ANALYTICS_URL and
// EXPO_PUBLIC_ANALYTICS_SECRET (development, tests, forks, self-built apps); the web app and the desktop app never track
// (analytics.web.ts). Agentbox talks to the user's own backend: never track prompts, chat contents, titles, file names,
// project or label names, model names, server addresses or node ids.
import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { createAnalytics, describeDevice } from '@mxgi/app-kit/analytics'
import { useAnalyticsState, watchVisits } from '@mxgi/app-kit/native'
import { useScreenViews as useKitScreenViews } from '@mxgi/app-kit/screens'
import { deviceLocale } from './i18n'
import { onboarded } from './onboarding'
import { savedTarget } from './transport'

const SECRET = process.env.EXPO_PUBLIC_ANALYTICS_SECRET
export const ANALYTICS_PRIVACY_URL = 'https://maxgierlachowski.github.io/agentbox-ui/privacy/#analytics'

const ios = Platform.OS === 'ios'
const constants = Platform.constants as { Brand?: string; Model?: string; osVersion?: string; interfaceIdiom?: string; Release?: string }
const version = Constants.expoConfig?.version
const build = ios ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode

const analytics = createAnalytics({
  url: process.env.EXPO_PUBLIC_ANALYTICS_URL,
  // The write client "App" of the project "Agentbox" in the shared OpenPanel: public, may only send events.
  clientId: 'd0885d83-dab4-4865-892e-5fdd25f24efa',
  secret: SECRET,
  enabled: !!SECRET,
  storage: AsyncStorage,
  storageKey: 'hk_analytics',
  ...describeDevice({
    app: 'Agentbox',
    release: build ? `${version} (${build})` : version,
    // The region of the language setting ("de-DE" → DE), not a location.
    country: /[-_]([A-Z]{2})\b/.exec(deviceLocale)?.[1],
    os: ios ? 'ios' : 'android',
    osVersion: String((ios ? constants.osVersion : constants.Release) ?? Platform.Version),
    brand: ios ? 'Apple' : constants.Brand,
    model: ios ? (constants.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone') : constants.Model,
  }),
})

/** `track` records an event; it is sent only after the user agreed. */
export const { available: analyticsAvailable, track, setConsent: setAnalyticsConsent } = analytics
/** true, false, or null while undecided (and in builds without analytics). */
export const useAnalyticsConsent = () => useAnalyticsState(analytics).consent
/** The saved answer has been read (the question must not flash up for a user who already answered). */
export const useAnalyticsLoaded = () => useAnalyticsState(analytics).loaded
export const useScreenViews = () => useKitScreenViews(track)

/** Started once by the root layout: the first start, app opens, and a retry of unsent events on every return. */
export function startAnalytics(): () => void {
  if (!analyticsAvailable) return () => {}
  let stopped = false
  let stop: (() => void) | undefined
  void (async () => {
    await analytics.ready
    // A new user: undecided, never onboarded and not paired. After an update the onboarding is already done.
    if (analytics.getState().consent === null && !(await onboarded()) && !(await savedTarget())) track('app_installed')
    if (!stopped) stop = watchVisits({ opened: () => track('app_opened'), returned: () => void analytics.flush() })
  })()
  return () => { stopped = true; stop?.() }
}
