import { useEffect } from 'react'
import { usePage } from '@/components/ui/page'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronRight } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { SectionContent, sectionLabel, sectionMeta, useSettingsSections } from '@/components/settings/sections'
import { useBotName } from '@/components/settings/SystemBotSection'
import { AccountLinks } from '@/components/settings/AccountLinks'
import { BoxHead, OpenSteps } from '@/components/settings/Overview'
import { ScreenHeader } from '@/components/settings/parts'
import { closeSettings, layoutFor, sectionFromUrl, showSettings, usePageAboveHome } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { t } from '@/lib/i18n'

/**
 * Settings on a phone (and tablet): /settings lists the sections, /settings?section=<id> is one section.
 * The desktop layout shows Settings inside the home screen (components/settings/SettingsShell.tsx), so a
 * deep link there opens that and goes home.
 */
export default function SettingsScreen() {
  const { section, item } = useLocalSearchParams<{ section?: string; item?: string }>()
  const wide = layoutFor(useWindowDimensions().width) === 'desktop'
  const named = sectionFromUrl(section)
  const sec = named === 'overview' && !wide ? undefined : named // the list is the overview here
  const insets = useSafeAreaInsets()
  // Touch: the sections on the page's edge (PHONE_EDGE on a phone), under the header's back arrow.
  const { pad } = usePage()
  usePageAboveHome()
  const plugins = useStore((s) => s.plugins.length)
  const groups = useSettingsSections()
  const bot = useBotName() // the bot's section shows its name (default "Ace")
  useEffect(() => {
    if (!wide) return
    showSettings(sec, item)
  }, [wide])
  if (wide) return <View className="flex-1 bg-background" />

  return (
    <View className="flex-1 bg-background" testID={sec ? `settings-screen-${sec}` : 'settings-screen'}>
      <ScreenHeader title={sec ? sectionLabel(sec, bot) : t('Einstellungen')} onBack={closeSettings} />
      <ScrollView contentContainerClassName={cn('mx-auto w-full max-w-content gap-6', D ? 'p-4' : 'pt-4')} contentContainerStyle={D ? { paddingBottom: insets.bottom + 24 } : { paddingBottom: insets.bottom + 24, paddingHorizontal: pad }} keyboardShouldPersistTaps="handled">
        {sec ? <SectionContent section={sec} item={item} /> : (
          <View className="gap-6" testID="settings-sections">
            <BoxHead />
            <OpenSteps />
            {groups.map((g) => (
              <View key={g.title} className="gap-2">
                <View className="px-1"><SectionLabel>{g.title}</SectionLabel></View>
                <Card className="overflow-hidden">
                  {g.sections.map((s, i) => {
                    const meta = sectionMeta(s, bot)
                    return (
                      <View key={s}>
                        {i > 0 && <View className="ml-14 h-px bg-border" />}
                        <Pressable onPress={() => showSettings(s)} className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-accent" accessibilityRole="button" accessibilityLabel={meta.label} testID={`settings-nav-${s}`}>
                          <View className="h-8 w-8 items-center justify-center rounded-lg bg-muted"><Icon as={meta.icon} size={16} /></View>
                          <View className="min-w-0 flex-1 gap-0.5">
                            <Text className="text-touch font-medium">{meta.label}</Text>
                            <Text className="text-xs text-muted-foreground" numberOfLines={1}>{meta.description}</Text>
                          </View>
                          {s === 'plugins' && plugins > 0 && <Text className="text-sm tabular-nums text-muted-foreground">{plugins}</Text>}
                          <Icon as={ChevronRight} size={16} tone="muted-foreground" />
                        </Pressable>
                      </View>
                    )
                  })}
                </Card>
              </View>
            ))}
            <AccountLinks />
          </View>
        )}
      </ScrollView>
    </View>
  )
}
