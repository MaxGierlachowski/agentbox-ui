// "Update available" of the native phone / tablet app (docs/app-updates.md). Google Play: Google's own dialog, then a
// sheet that offers the restart. TestFlight and the App Store: this sheet, "Update" opens the app's page there.
// It looks on start and on every return, and asks only in a quiet moment: never over the pairing, the onboarding and
// its tour, the camera, a picker, an open sheet or keyboard, unsent input or another question of the app.
import { TextInput, View } from 'react-native'
import { useSegments } from 'expo-router'
import { useUpdatePrompt } from '@mxgi/app-kit/native'
import type { UpdateOffer } from '@mxgi/app-kit/updates'
import { backendBehind } from '@shared/backend-version'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { analyticsAvailable, useAnalyticsConsent } from '@/lib/analytics'
import { updater } from '@/lib/app-update'
import { systemUiOpen } from '@/lib/busy'
import { hasAnyEdits } from '@/lib/item-edits'
import { hasLayer } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { useTourStep } from '@/lib/tour'
import { unsentState } from '@/lib/unsent'
import { t } from '@/lib/i18n'
import APP from '../../version.json'

/** Screens that are an input, the camera or the first steps. */
const NOT_OVER = ['onboarding', 'pair', 'scan', 'demo', 'new', 'support']

/** What only shows by asking; the kit itself watches the keyboard and whether the app is in front. */
const quietNow = () => !TextInput.State.currentlyFocusedInput() && !hasLayer() && !systemUiOpen() && unsentState() === 'none' && !hasAnyEdits()

export function AppUpdatePrompt() {
  const consent = useAnalyticsConsent()
  const tour = useTourStep()
  const screen = useSegments()[0] ?? ''
  // Paired and not the demo: nobody gets asked (and nothing is looked up) before the app is in use.
  const inUse = useStore((s) => !s.demo && s.auth !== 'unknown' && s.auth !== 'unpaired')
  // The backend's own hint (BackendVersionHint) goes first; until the backend answered it is not known.
  const settled = useStore((s) => s.auth !== 'connecting' && (s.auth !== 'ok' || !!s.backend) && !(s.backend && !s.backendHintClosed && backendBehind(APP.version, s.backend.version)))
  const free = settled && tour === null && !(analyticsAvailable && consent === null) && !NOT_OVER.includes(screen)
  const { asking, accept, dismiss } = useUpdatePrompt(updater, { enabled: inUse, calm: free, isCalm: quietNow })

  if (!asking) return null
  const restart = asking.kind === 'restart'
  return (
    <BottomSheet open onClose={dismiss} testID="app-update">
      <View className="gap-3 px-1 pb-2 pt-1">
        <Text className="text-lg font-semibold">{restart ? t('Update geladen') : t('Update verfügbar')}</Text>
        <Text className="text-touch leading-6 text-muted-foreground">{message(asking)}</Text>
        <View className="flex-row gap-3">
          <Button variant="outline" className="flex-1" onPress={dismiss} testID="app-update-later"><Text>{t('Später')}</Text></Button>
          <Button className="flex-1" onPress={() => void accept()} testID="app-update-accept"><Text>{restart ? t('Neu starten') : t('Aktualisieren')}</Text></Button>
        </View>
      </View>
    </BottomSheet>
  )
}

function message(o: UpdateOffer) {
  if (o.kind === 'restart') return t('Die neue Version ist bereit. Die App startet dafür kurz neu.')
  if (o.source === 'testflight') return t('In TestFlight gibt es eine neue Version: {version} (Build {build}).', { version: o.version, build: o.build })
  if (o.source === 'play') return t('Bei Google Play gibt es eine neue Version.')
  return t('Im App Store gibt es eine neue Version: {version}.', { version: o.version })
}
