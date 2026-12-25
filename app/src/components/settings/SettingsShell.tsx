// Settings in the wide layout: an area of the home screen under the same header as Board and Inbox
// (DesktopHome). The sections on the left, the open one on the right at a readable width (720 px); a
// plugin's settings open in the same place, with "Plugins ›" to go back. Esc goes back one level.
import { Pressable, ScrollView, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { showSettings, type SettingsNav } from '@/lib/nav'
import { ArrowUpRight } from 'lucide-react-native'
import { isWebDesktop as D } from '@/lib/web-input'
import { ACCOUNT, GROUPS } from '@/proto/Settings'
import { account, useProto } from '@/proto/state'
import { openSteps } from '@/proto/steps'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { SectionContent, sectionMeta } from './sections'
import { useBotName } from './SystemBotSection'
import { PluginSettingsPage } from './PluginSettingsPage'

const ROW = cn(D ? 'h-8' : 'h-10', 'flex-row items-center gap-2.5 rounded-md px-2.5 web:transition-colors')

function NavItem({ id, active, count }: { id: SettingsNav['section']; active: boolean; count?: number }) {
  const bot = useBotName() // the bot's section shows its name (default "Ace")
  const meta = sectionMeta(id, bot)
  return (
    <Pressable
      onPress={() => showSettings(id)}
      className={cn(ROW, active ? 'bg-muted' : 'web:hover:bg-muted/50')}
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
  const open = useProto((s) => openSteps(s).length)
  return (
    <View className="flex-1 flex-row" testID="settings-shell">
      <View className="w-60 border-r border-border">
      <ScrollView className="flex-1" contentContainerClassName="gap-0.5 px-3 pb-4 pt-4" accessibilityRole="tablist">
        <Text className="px-2.5 pb-2 text-label font-semibold text-muted-foreground">{t('Einstellungen')}</Text>
        <NavItem id="overview" active={nav.section === 'overview'} count={open} />
        {GROUPS.map((g) => (
          <View key={g.title} className="gap-0.5 pt-4">
            <Text className="px-2.5 pb-1 text-meta font-medium text-muted-foreground">{g.title}</Text>
            {g.ids.map((s) => <NavItem key={s} id={s} active={nav.section === s} />)}
          </View>
        ))}
      </ScrollView>
        <View className="gap-0.5 border-t border-border px-3 pb-3 pt-3" testID="settings-account-nav">
          <Text className="px-2.5 pb-1 text-meta font-medium text-muted-foreground">Your Agentbox account</Text>
          {ACCOUNT.map((a) => (
            <Pressable key={a.page} accessibilityRole="link" testID={`account-${a.page}`} onPress={() => account(a.page)} className={cn(ROW, 'web:hover:bg-muted/50')}>
              <Icon as={a.icon} size={15} tone="muted-foreground" />
              <Text className="flex-1 text-dense text-muted-foreground">{a.label}</Text>
              <Icon as={ArrowUpRight} size={13} tone="muted-foreground" />
            </Pressable>
          ))}
        </View>
      </View>
      <ScrollView className="flex-1" contentContainerClassName="mx-auto w-full max-w-content px-8 pb-16 pt-8" keyboardShouldPersistTaps="handled">
        {nav.plugin
          ? <PluginSettingsPage key={nav.plugin} id={nav.plugin} />
          : <SectionContent key={nav.section} section={nav.section} />}
      </ScrollView>
    </View>
  )
}
