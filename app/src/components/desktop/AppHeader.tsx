// The one header of the wide layout: brand and connection, the tabs, search, settings and "new chat". It stands above
// the home screen (DesktopHome) and above every page that opens over it (PageHeader).
import { useCarMode } from '@/lib/car-mode'
import { CarHeader } from '../CarHeader'
import { memo } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Plus, Search, Settings, X } from 'lucide-react-native'
import { BrandTile } from '@/components/BrandTile'
import { ConnectionDot } from '@/components/ConnectionDot'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Kbd } from '@/components/ui/kbd'
import { badgeCount, exitDemo, useStore } from '@/lib/store'
import { useTabs, type TabDef } from '@/lib/tabs'
import { useCan } from '@/lib/me'
import { closeSettings, showNewChat, showSearch, showSettings, showTab, toHome, useNav } from '@/lib/nav'
import { isWebDesktop as D } from '@/lib/web-input'
import { isDesktop, isMac } from '@/lib/desktop'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { shadow } from '@/lib/shadow'
import { tourTarget } from '@/lib/tour'

// The macOS window has no title bar (Tauri titleBarStyle "Overlay"): the header is the drag region
// and leaves room for the traffic lights.
const TRAFFIC_LIGHTS = isDesktop && isMac ? 88 : 0
const drag = isDesktop ? ({ dataSet: { tauriDragRegion: '' } } as object) : {}

/** One tab of the header. A component of its own: defined inside Header it was a new type on every render (all tabs remounted). */
const HeaderTab = memo(function HeaderTab({ id, icon, label, plugin, selected, badge, iconOnly, page }: TabDef & { selected: boolean; badge: number; iconOnly: boolean; page?: boolean }) {
  // Plugin tabs always carry their name as tooltip; another tab only while it shows just its icon (Artifacts, narrow).
  const tip = plugin || iconOnly
  return (
    <Pressable ref={page ? undefined : tourTarget(`tab-${id}`)} testID={`${page ? 'page-' : ''}tab-${id}`} onPress={() => { showTab(id); if (page) toHome() }} {...(tip ? ({ dataSet: { tip: label } } as object) : {})} className={cn(D ? 'h-8' : 'h-10', 'flex-row items-center gap-1.5 rounded-md border border-transparent web:transition-colors', D ? 'px-2.5' : 'px-2', selected ? 'bg-background dark:border-input dark:bg-input/30' : 'web:hover:bg-background/50')} style={selected ? shadow('sm') : undefined} accessibilityRole="tab" {...(tip ? { accessibilityLabel: label } : {})} accessibilityState={{ selected: selected }} aria-selected={selected}>
      <Icon as={icon} size={14} tone={selected ? 'foreground' : 'muted-foreground'} />
      {!iconOnly && <Text className={cn('text-[14px] font-medium', !selected && 'text-muted-foreground')}>{label}</Text>}
      {badge > 0 && <View className="h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1"><Text className="text-[10px] font-semibold tabular-nums text-primary-foreground">{badge > 99 ? '99+' : badge}</Text></View>}
    </Pressable>
  )
})

/** `page`: on a page above the home screen (a setup step, support); its buttons lead back there first. Test ids of its
 *  own, because both headers exist for a moment while a page closes. */
export function AppHeader({ page }: { page?: boolean }) {
  const currentTab = useStore((s) => s.tab)
  const demo = useStore((s) => s.demo)
  const badge = useStore((s) => badgeCount(s))
  const tabs = useTabs()
  const create = useCan('cards.create')
  const settings = useNav((n) => !!n.settings) && !page
  // While Settings or a page are open no tab is selected; a tab goes back to it.
  const tab = settings || page ? null : currentTab
  const home = (then: () => void) => () => { if (page) toHome(); then() }
  // Narrow windows (1024): with two or more plugins their tabs show only the icon (the name is the tooltip and the
  // accessible label), so another plugin does not push "New chat" out of the window.
  const { width } = useWindowDimensions()
  // Artifacts (ADR 0044) shows only its icon below 1180 as well; the search field gives way down to 96 px.
  const narrow = width < 1180
  const pluginsIconOnly = narrow && tabs.filter((x) => x.plugin).length > 1
  // iPad: the status bar sits on top of the window, so the header starts below it (0 on web and desktop).
  const top = useSafeAreaInsets().top
  if (useCarMode()) return <CarHeader page={page} />
  return (
    // 48 px like the web UI's header; 52 px in the desktop app, where the traffic lights sit in it; 56 px on touch screens.
    <View {...drag} className="flex-row items-center gap-2 border-b border-border bg-background pr-3" style={{ paddingLeft: TRAFFIC_LIGHTS || 16, paddingTop: top, height: (D ? 52 : 56) + top }}>
      <View {...drag} className="mr-1 flex-row items-center gap-2">
        <BrandTile size={24} />
        <Text {...drag} className="text-sm font-semibold tracking-tight">Agentbox</Text>
        <ConnectionDot className="h-1.5 w-1.5" />
        {demo && (
          <Pressable accessibilityRole="button" onPress={async () => { await exitDemo(); router.replace('/signin') }} className="flex-row items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5">
            <Text className="text-xs font-medium text-primary">Demo</Text><Icon as={X} size={12} tone="primary" />
          </Pressable>
        )}
      </View>
      <View className="flex-row items-center gap-0.5 rounded-lg bg-muted p-0.5" accessibilityRole="tablist">
        {tabs.map((x) => <HeaderTab key={x.id} {...x} selected={tab === x.id} badge={x.id === 'inbox' ? badge : 0} iconOnly={x.plugin ? pluginsIconOnly : !!x.more && narrow} page={page} />)}
      </View>
      <Pressable accessibilityRole="button" onPress={home(showSearch)} className={cn('ml-2 w-[272px] min-w-24 shrink flex-row items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 web:transition-colors web:hover:bg-muted', D ? 'h-9' : 'h-10')} accessibilityLabel={t('Suche')} {...({ dataSet: { tip: 'off' } } as object)}>
        <Icon as={Search} size={14} tone="muted-foreground" />
        <Text className="flex-1 text-label text-muted-foreground" numberOfLines={1}>{t('Suchen oder Befehl …')}</Text>
        {D && <Kbd>⌘K</Kbd>}
      </Pressable>
      <View {...drag} className="flex-1 self-stretch" />
      <Button variant="ghost" size="icon-sm" className={cn(settings && 'bg-muted')} onPress={() => (settings ? closeSettings() : showSettings())} accessibilityLabel={t('Einstellungen')} accessibilityState={{ selected: settings }} testID={page ? 'page-header-settings' : 'header-settings'} ref={page ? undefined : tourTarget('header-settings')} {...({ dataSet: { tip: `${t('Einstellungen')}  ⌘,` } } as object)}><Icon as={Settings} size={16} tone={settings ? 'foreground' : 'muted-foreground'} /></Button>
      {create && <Button size={D ? 'default' : 'sm'} className="ml-1" onPress={home(showNewChat)} accessibilityHint="⌘N" ref={page ? undefined : tourTarget('new-chat')}><Icon as={Plus} size={16} tone="primary-foreground" /><Text>{t('Neuer Chat')}</Text></Button>}
    </View>
  )
}
