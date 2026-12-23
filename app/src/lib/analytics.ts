// Product analytics of the store app (iOS, Android) through the developer's OpenPanel; docs/analytics.md lists every
// event. Opt-in: nothing leaves the phone before the user agrees (components/AnalyticsConsent.tsx asks once, Settings →
// About has the switch), and a no drops what was collected. Off in builds without EXPO_PUBLIC_ANALYTICS_URL and
// EXPO_PUBLIC_ANALYTICS_SECRET (development, tests, forks, self-built apps); the web app and the desktop app never track
// (analytics.web.ts). Agentbox talks to the user's own backend: never track prompts, chat contents, titles, file names,
// project or label names, model names, server addresses or node ids.
import { useEffect, useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'
import { useSegments } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { createAnalytics, type AnalyticsProps } from './analytics-core'
import { deviceLocale } from './i18n'
import { onboarded } from './onboarding'
import { savedTarget } from './transport'

const API = process.env.EXPO_PUBLIC_ANALYTICS_URL
const SECRET = process.env.EXPO_PUBLIC_ANALYTICS_SECRET
/** The write client "App" of the project "Agentbox" in the shared OpenPanel: public, may only send events. */
const CLIENT_ID = 'd0885d83-dab4-4865-892e-5fdd25f24efa'
const KEY = 'hk_analytics'
/** Coming back sooner than this (a permission dialog, a glance at another app) is the same visit. */
const NEW_VISIT_MS = 5 * 60_000

export const analyticsAvailable = !!API && !!SECRET
export const ANALYTICS_PRIVACY_URL = 'https://maxgierlachowski.github.io/agentbox-ui/privacy/#analytics'

const constants = Platform.constants as { Brand?: string; Manufacturer?: string; Model?: string; osVersion?: string; interfaceIdiom?: string; Release?: string }
const osVersion = String(Platform.OS === 'ios' ? (constants.osVersion ?? Platform.Version) : (constants.Release ?? Platform.Version))
const version = Constants.expoConfig?.version
const build = Platform.OS === 'ios' ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode
const device: AnalyticsProps = {
  release: build ? `${version} (${build})` : version,
  // The region of the language setting ("de-DE" → DE), not a location.
  country: /[-_]([A-Z]{2})\b/.exec(deviceLocale)?.[1],
  __os: Platform.OS === 'ios' ? 'iOS' : 'Android',
  __osVersion: osVersion,
  __brand: Platform.OS === 'ios' ? 'Apple' : constants.Brand,
  __model: Platform.OS === 'ios' ? (constants.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone') : constants.Model,
  // OpenPanel would look up the city of the sender's address; the country above is enough.
  __ip: '127.0.0.1',
}
/** OpenPanel takes senders without an operating system for servers. */
const userAgent = Platform.OS === 'ios'
  ? `Agentbox (iPhone; CPU iPhone OS ${osVersion.replaceAll('.', '_')} like Mac OS X)`
  : `Agentbox (Linux; Android ${osVersion})`

const analytics = analyticsAvailable
  ? createAnalytics({
    url: API!.replace(/\/$/, ''), clientId: CLIENT_ID, secret: SECRET!, device, userAgent,
    load: () => AsyncStorage.getItem(KEY), save: (v) => AsyncStorage.setItem(KEY, v),
  })
  : null

/** Records an event; sent only after the user agreed. */
export function track(name: string, properties: AnalyticsProps = {}) {
  analytics?.track(name, properties)
}

export const setAnalyticsConsent = (consent: boolean) => analytics?.setConsent(consent) ?? Promise.resolve()

const noSubscribe = () => () => {}
/** true, false, or null while undecided (and in builds without analytics). */
export function useAnalyticsConsent(): boolean | null {
  return useSyncExternalStore(analytics?.subscribe ?? noSubscribe, () => analytics?.getState().consent ?? null)
}
/** The saved answer has been read (the question must not flash up for a user who already answered). */
export function useAnalyticsLoaded(): boolean {
  return useSyncExternalStore(analytics?.subscribe ?? noSubscribe, () => !!analytics?.loaded())
}

/** Started once by the root layout: the first start, app opens, and a retry of unsent events on every return. */
export function startAnalytics(): () => void {
  if (!analytics) return () => {}
  void (async () => {
    await analytics.ready
    // A new user: undecided, never onboarded and not paired. After an update the onboarding is already done.
    if (analytics.getState().consent === null && !(await onboarded()) && !(await savedTarget())) track('app_installed')
    track('app_opened')
  })()
  let leftAt = 0
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') leftAt = Date.now()
    if (state !== 'active' || !leftAt) return
    if (Date.now() - leftAt > NEW_VISIT_MS) track('app_opened')
    leftAt = 0
    void analytics.flush()
  })
  return () => sub.remove()
}

/** Tracks every screen by its route pattern ("/thread/[id]"), so no ids are sent. */
export function useScreenViews() {
  const path = `/${useSegments().filter((s) => !s.startsWith('(')).join('/')}`
  useEffect(() => track('screen_view', { __path: path }), [path])
}
