// Settings at a glance: which Agentbox this is, what is still to set up, and the ways to the Agentbox account.
// The first page in the wide layout; on a phone the same parts stand around the list of sections.
import { Pressable, View } from 'react-native'
import { ArrowUpRight, ChevronRight, Server } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useBox } from '@/lib/box-api'
import { useOpenSetups } from '@/lib/box-setup'
import { openExternal } from '@/lib/desktop'
import { showSettings, type BuiltinSettingsSection } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { relTime, t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingsGroup } from './parts'
import { AccountLinks, useAccountPages } from './AccountLinks'
import { useBotName } from './SystemBotSection'
import { sectionMeta } from './sections'

export function BoxHead() {
  const name = useStore((s) => s.accounts.find((a) => a.id === s.account)?.name)
  const version = useStore((s) => s.backend?.version)
  const live = useStore((s) => s.live)
  const startedAt = useBox<{ startedAt: string }>('system/info').data?.startedAt
  const manage = useAccountPages().find((p) => p.page === 'dashboard')
  return (
    <Card className="flex-row items-center gap-3 px-4 py-3.5" testID="settings-box">
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary"><Icon as={Server} size={19} tone="primary-foreground" /></View>
      <View className="min-w-0 flex-1">
        <Text className="text-touch font-semibold" numberOfLines={1}>{name || 'Agentbox'}</Text>
        <Text className="text-xs text-muted-foreground">{[live ? t('Verbunden') : t('Nicht verbunden'), startedAt ? t('gestartet {when}', { when: relTime(Date.parse(startedAt) / 1000) }) : version && t('Version {v}', { v: version })].filter(Boolean).join(' · ')}</Text>
      </View>
      {manage && <Button size="sm" variant="outline" onPress={() => openExternal(manage.url)} accessibilityRole="link" accessibilityLabel={manage.label}><Text>{t('Verwalten')}</Text><Icon as={ArrowUpRight} size={14} /></Button>}
    </Card>
  )
}

/** Where in Settings an open part of the setup is done; a newer box can name parts this app does not know. */
export const SECTION_OF: Partial<Record<string, BuiltinSettingsSection>> = { ai: 'ai', you: 'bot', repos: 'code', accounts: 'apps', toolkit: 'skills', soul: 'bot', routines: 'automations', agents: 'agents', browser: 'browser', devices: 'devices' }

export function OpenSteps() {
  const open = useOpenSetups().filter((id) => SECTION_OF[id])
  const bot = useBotName()
  if (!open.length) return null
  return (
    <SettingsGroup title={t('Noch einzurichten · {n}', { n: open.length })} testID="settings-open-steps">
      {open.map((id) => {
        const section = SECTION_OF[id]!
        const { icon, label, description } = sectionMeta(section, bot)
        return (
          <Pressable key={id} accessibilityRole="button" testID={`open-step-${id}`} onPress={() => showSettings(section)} className="min-h-14 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50">
            <View className="h-8 w-8 items-center justify-center rounded-lg bg-primary/15"><Icon as={icon} size={16} tone="primary" /></View>
            <View className="min-w-0 flex-1">
              <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{label}</Text>
              <Text className="text-xs text-muted-foreground">{description}</Text>
            </View>
            <Icon as={ChevronRight} size={16} tone="muted-foreground" />
          </Pressable>
        )
      })}
    </SettingsGroup>
  )
}

export function Overview() {
  return <><BoxHead /><OpenSteps /><AccountLinks /></>
}
