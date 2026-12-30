import { useState } from 'react'
import { ScrollView, View, useWindowDimensions } from 'react-native'
import { router } from 'expo-router'
import { Ellipsis, Inbox, Plus, Search, Settings, X } from 'lucide-react-native'
import { badgeCount, exitDemo, useStore } from '@/lib/store'
import { showNewChat, showSearch, showSettings, showTab, toHome, useNav, closeSettings } from '@/lib/nav'
import { useWriteRequests } from '@/lib/write-requests'
import { useCan } from '@/lib/me'
import { useTabs } from '@/lib/tabs'
import { t } from '@/lib/i18n'
import { snoozedCount } from '@/lib/board'
import { BrandTile } from './BrandTile'
import { Button } from './ui/button'
import { Icon } from './ui/icon'
import { Text } from './ui/text'
import { BottomSheet, SheetItem } from './ui/bottom-sheet'
import { ArchivedFilter } from './archive/Archive'
import { SnoozedFilter } from './snooze/Snooze'
import { LabelFilterBar, ProjectSwitcher } from './places/Places'

export function CarHeader({ page }: { page?: boolean }) {
  const [more, setMore] = useState(false)
  const { width, height } = useWindowDimensions()
  const tabs = useTabs()
  const create = useCan('cards.create')
  const current = useStore((state) => state.tab)
  const demo = useStore((state) => state.demo)
  const badge = useStore(badgeCount) + useWriteRequests().length
  const places = useStore((state) => !!state.places)
  const snoozed = useStore((state) => snoozedCount(state.sessions))
  const archived = useStore((state) => state.boardArchive.count)
  const settings = useNav((nav) => !!nav.settings)
  const home = (action: () => void) => () => { setMore(false); if (page) toHome(); action() }
  const compact = width < 720
  return (
    <View className="flex-row flex-wrap items-center gap-2 border-b border-border bg-background px-2 py-2.5">
      {width >= 420 && <Button variant="ghost" onPress={home(() => showTab('board'))} accessibilityLabel="Board">
        <BrandTile size={36} />
        {!compact && <Text className="text-xl font-semibold">Agentbox</Text>}
      </Button>}
      {width >= 360 && <View className="flex-1" />}
      <Button variant="ghost" size="icon" accessibilityLabel={t('Suche')} onPress={home(showSearch)}><Icon as={Search} /></Button>
      <Button variant={current === 'inbox' && !settings ? 'secondary' : 'ghost'} accessibilityLabel={badge ? 'Inbox ' + badge : 'Inbox'} onPress={home(() => showTab('inbox'))}>
        <Icon as={Inbox} />
        {!compact && <Text>Inbox</Text>}
        {badge > 0 && width >= 480 && <Text className="font-semibold text-primary">{badge}</Text>}
      </Button>
      <Button variant="ghost" size="icon" accessibilityLabel={t('Mehr')} onPress={() => setMore(true)}><Icon as={Ellipsis} /></Button>
      <Button variant="ghost" size="icon" accessibilityLabel={t('Einstellungen')} testID="header-settings" onPress={() => settings ? closeSettings() : showSettings()}><Icon as={Settings} /></Button>
      {create && <Button onPress={home(showNewChat)} accessibilityLabel={t('Neuer Chat')}><Icon as={Plus} tone="primary-foreground" />{!compact && <Text>{t('Neuer Chat')}</Text>}</Button>}
      <BottomSheet open={more} onClose={() => setMore(false)} testID="car-more">
        <ScrollView style={{ maxHeight: height * 0.8 }} contentContainerClassName="gap-2">
          {tabs.map((tab) => <SheetItem key={tab.id} icon={tab.icon} label={tab.label} selected={!settings && current === tab.id} onPress={home(() => showTab(tab.id))} />)}
          {places && <ProjectSwitcher wide={false} />}
          <LabelFilterBar />
          <SnoozedFilter count={snoozed} />
          <ArchivedFilter count={archived} />
          {demo && <SheetItem icon={X} label={t('Demo beenden')} onPress={home(async () => { await exitDemo(); router.replace('/pair') })} />}
        </ScrollView>
      </BottomSheet>
    </View>
  )
}
