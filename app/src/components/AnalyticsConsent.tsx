// Asks once whether the store app may send usage data (lib/analytics.ts). Both answers are equally easy; closing the
// sheet counts as no. Not over the onboarding's stage or the camera; Settings → About → "Nutzungsdaten teilen" changes
// the answer later. Builds without analytics (web, desktop, development, forks) never show it.
import { Linking, View } from 'react-native'
import { useSegments } from 'expo-router'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { ANALYTICS_PRIVACY_URL, analyticsAvailable, setAnalyticsConsent, useAnalyticsConsent, useAnalyticsLoaded } from '@/lib/analytics'
import { useStore } from '@/lib/store'
import { t } from '@/lib/i18n'

const NOT_OVER = ['onboarding', 'scan']

export function AnalyticsConsent() {
  const consent = useAnalyticsConsent()
  const loaded = useAnalyticsLoaded()
  const started = useStore((s) => s.auth !== 'unknown')
  const screen = useSegments()[0] ?? ''
  if (!analyticsAvailable || !loaded || consent !== null || !started || NOT_OVER.includes(screen)) return null
  const answer = (yes: boolean) => { void setAnalyticsConsent(yes) }
  return (
    <BottomSheet open onClose={() => answer(false)} testID="analytics-consent">
      <View className="gap-3 px-1 pb-2 pt-1">
        <Text className="text-lg font-semibold">{t('Hilfst du, Agentbox besser zu machen?')}</Text>
        <Text className="text-touch leading-6 text-muted-foreground">
          {t('Dürfen wir sehen, welche Bildschirme und Funktionen du nutzt? Die Daten laufen unter einer Zufallsnummer, liegen nur auf dem eigenen Server des Entwicklers und werden nie verkauft. Deine Chats, Nachrichten, Dateien, Projekte und die Adresse deines Backends sind nie dabei.')}
        </Text>
        <Text className="text-touch leading-6 text-muted-foreground">{t('Du kannst das jederzeit unter Einstellungen → Über ändern.')}</Text>
        <Text className="self-start py-2 text-touch font-medium text-primary" accessibilityRole="link" onPress={() => Linking.openURL(ANALYTICS_PRIVACY_URL)}>{t('Datenschutz')}</Text>
        <View className="flex-row gap-3">
          <Button variant="outline" className="flex-1" onPress={() => answer(false)} testID="analytics-consent-no"><Text>{t('Nein, danke')}</Text></Button>
          <Button variant="outline" className="flex-1" onPress={() => answer(true)} testID="analytics-consent-yes"><Text>{t('Ja, gern')}</Text></Button>
        </View>
      </View>
    </BottomSheet>
  )
}
