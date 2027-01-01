// Settings in the wide layout: an area of the home screen under the same header as Board and Inbox
// (DesktopHome). The sections on the left, the open one on the right at a readable width (720 px); a
// plugin's settings open in the same place, with "Plugins ›" to go back. Esc goes back one level.
import { Pressable, ScrollView, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { showSettings, type SettingsNav } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { AccountNav } from './AccountLinks'
import { useMySetups } from './Overview'
import { SectionContent, sectionMeta, useSettingsSections } from './sections'
import { useBotName } from './SystemBotSection'
import { PluginSettingsPage } from './PluginSettingsPage'

function NavItem({ id, active, count }: { id: SettingsNav['section']; active: boolean; count?: number }) {
  const bot = useBotName() // the bot's section shows its name (default "Ace")
  const meta = sectionMeta(id, bot)
  return (
    <Pressable
      onPress={() => showSettings(id)}
      className={cn('flex-row items-center gap-2.5 rounded-md px-2.5 web:transition-colors', D ? 'h-8' : 'h-10', active ? 'bg-muted' : 'web:hover:bg-muted/50')}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      aria-selected={active}
      testID={`settings-nav-${id}`}
    >
      <Icon as={meta.icon} size={15} tone={active ? 'foreground' : 'muted-foreground'} />
      <Text className={cn('flex-1 text-dense', active ? 'font-medium' : 'text-muted-foreground')}>{meta.label}</Text>
      {!!count && <Text className="text-meta tabular-nums text-muted-foreground">{count}</Text>}
    </Pressable>
  )
}

export function SettingsShell({ nav }: { nav: SettingsNav }) {
  const plugins = useStore((s) => s.plugins.length)
  const groups = useSettingsSections()
  const open = useMySetups().length
  return (
    <View className="flex-1 flex-row" testID="settings-shell">
      <View className="w-[248px] border-r border-border">
        <ScrollView contentContainerClassName="gap-0.5 px-3 py-4" accessibilityRole="tablist">
          <Text className="px-2.5 pb-2 text-label font-semibold text-muted-foreground">{t('Einstellungen')}</Text>
          <NavItem id="overview" active={nav.section === 'overview'} count={open} />
          {groups.map((g) => (
            <View key={g.title} className="gap-0.5 pt-3">
              <Text className="px-2.5 pb-1 text-meta font-medium text-muted-foreground">{g.title}</Text>
              {g.sections.map((s) => <NavItem key={s} id={s} active={nav.section === s} count={s === 'plugins' ? plugins : undefined} />)}
            </View>
          ))}
        </ScrollView>
        <AccountNav />
      </View>
      {/* Focusable: the keyboard scrolls it, also while a section is still loading (its placeholder has nothing to focus). */}
      <ScrollView className="flex-1" contentContainerClassName="mx-auto w-full max-w-content px-8 pb-16 pt-8" keyboardShouldPersistTaps="handled" {...({ tabIndex: 0 } as object)}>
        {nav.plugin
          ? <PluginSettingsPage key={nav.plugin} id={nav.plugin} />
          : <SectionContent key={`${nav.section}/${nav.item}`} section={nav.section} item={nav.item} />}
      </ScrollView>
    </View>
  )
}
