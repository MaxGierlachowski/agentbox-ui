// The web app and the desktop app send no analytics: only the store app on phones asks (lib/analytics.ts).
import type { AnalyticsProps } from '@mxgi/app-kit/analytics'

export const analyticsAvailable = false
export const ANALYTICS_PRIVACY_URL = 'https://maxgierlachowski.github.io/agentbox-ui/privacy/#analytics'
export function track(_name: string, _properties: AnalyticsProps = {}) {}
export const setAnalyticsConsent = (_consent: boolean) => Promise.resolve()
export const useAnalyticsConsent = (): boolean | null => null
export const useAnalyticsLoaded = () => false
export const startAnalytics = () => () => {}
export function useScreenViews() {}
