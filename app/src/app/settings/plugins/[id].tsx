import { useEffect } from 'react'
import { usePage } from '@/components/ui/page'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { ScrollView, View, useWindowDimensions } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PluginSettingsPage } from '@/components/settings/PluginSettingsPage'
import { ScreenHeader } from '@/components/settings/parts'
import { closeSettings, layoutFor, showSettings, usePageAboveHome } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { t } from '@/lib/i18n'

/** One plugin's settings on a phone (/settings/plugins/<id>); the desktop opens it inside Settings → Plugins. */
export default function PluginSettingsScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>()
  const id = decodeURIComponent(String(raw))
  const name = useStore((s) => s.plugins.find((p) => p.id === id)?.name)
  const wide = layoutFor(useWindowDimensions().width) === 'desktop'
  const insets = useSafeAreaInsets()
  // Touch: the sections on the page's edge (PHONE_EDGE on a phone), under the header's back arrow.
  const { pad } = usePage()
  usePageAboveHome()
  useEffect(() => {
    if (!wide) return
    showSettings('plugins', id)
  }, [wide])
  if (wide) return <View className="flex-1 bg-background" />
  return (
    <View className="flex-1 bg-background" testID="plugin-settings-screen">
      <ScreenHeader title={name || t('Plugin')} onBack={closeSettings} />
      <ScrollView contentContainerClassName={cn('mx-auto w-full max-w-content', D ? 'p-4' : 'pt-4')} contentContainerStyle={D ? { paddingBottom: insets.bottom + 24 } : { paddingBottom: insets.bottom + 24, paddingHorizontal: pad }} keyboardShouldPersistTaps="handled">
        <PluginSettingsPage id={id} />
      </ScrollView>
    </View>
  )
}
