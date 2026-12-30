// Settings at a glance: which Agentbox this is, what is still to set up, and the ways to the Agentbox account.
// The first page in the wide layout; on a phone the same parts stand around the list of sections.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ArrowUpRight, ChevronRight, Server } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { usePartOf } from '@/components/setup/parts'
import { useBox, type SetupId } from '@/lib/box-api'
import { isDefaultName } from '@/lib/accounts'
import { showSetup, useOpenSetups } from '@/lib/box-setup'
import { openExternal } from '@/lib/desktop'
import { useMe } from '@/lib/me'
import { can, type Right } from '@shared/rights'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { relTime, t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingsGroup } from './parts'
import { AccountLinks, useAccountPages } from './AccountLinks'

/** An attempt that takes longer than this has failed. */
const CONNECT_MS = 15_000

/** Whether the box answers: "connecting" while the app still tries. */
function useConnection() {
  const live = useStore((s) => s.live)
  const failed = useStore((s) => s.auth === 'offline' || s.auth === 'refused')
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (live) return
    const timer = setTimeout(() => setLate(true), CONNECT_MS)
    return () => clearTimeout(timer)
  }, [live])
  return live ? 'ok' : failed || late ? 'lost' : 'connecting'
}

export function BoxHead() {
  const name = useStore((s) => s.accounts.find((a) => a.id === s.account)?.name)
  const version = useStore((s) => s.backend?.version)
  const connection = useConnection()
  const { startedAt, hostname } = useBox<{ startedAt: string; hostname?: string }>('system/info').data ?? {}
  const manage = useAccountPages().find((p) => p.page === 'dashboard')
  return (
    <Card className="flex-row items-center gap-3 px-4 py-3.5" testID="settings-box">
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary"><Icon as={Server} size={19} tone="primary-foreground" /></View>
      <View className="min-w-0 flex-1">
        <Text className="text-touch font-semibold" numberOfLines={1}>{isDefaultName(name) ? hostname || 'Agentbox' : name}</Text>
        {connection === 'connecting' ? (
          <View className="flex-row items-center gap-1.5"><Spinner /><Text className="text-xs text-muted-foreground">{t('Verbindet …')}</Text></View>
        ) : <Text className="text-xs text-muted-foreground">{[connection === 'ok' ? t('Verbunden') : t('Nicht verbunden'), startedAt ? t('gestartet {when}', { when: relTime(Date.parse(startedAt) / 1000) }) : version && t('Version {v}', { v: version })].filter(Boolean).join(' · ')}</Text>}
      </View>
      {manage && <Button size="sm" variant="outline" onPress={() => openExternal(manage.url)} accessibilityRole="link" accessibilityLabel={manage.label}><Text>{t('Verwalten')}</Text><Icon as={ArrowUpRight} size={14} /></Button>}
    </Card>
  )
}

/** What a part of the setup needs; the others are for everybody. */
const NEEDS: Partial<Record<SetupId, Right>> = { ai: 'ai.manage', repos: 'code.manage', accounts: 'code.manage', toolkit: 'apps.manage', soul: 'ace.manage', routines: 'automations.manage', browser: 'browser.use' }
/** The parts of the setup that are open and that one may do. */
export function useMySetups() {
  const me = useMe()
  return useOpenSetups().filter((id) => { const right = NEEDS[id]; return !me || !right || can(me, right) })
}

/** The same parts as the cards on the board; each opens its own page. */
export function OpenSteps() {
  const open = useMySetups()
  const partOf = usePartOf()
  if (!open.length) return null
  return (
    <SettingsGroup title={t('Noch einzurichten · {n}', { n: open.length })} testID="settings-open-steps">
      {open.map((id) => {
        const { icon, title, minutes } = partOf(id)
        return (
          <Pressable key={id} accessibilityRole="button" testID={`open-step-${id}`} onPress={() => showSetup(id)} className="min-h-14 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50">
            <View className="h-8 w-8 items-center justify-center rounded-lg bg-primary/15"><Icon as={icon} size={16} tone="primary" /></View>
            <View className="min-w-0 flex-1">
              <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{title}</Text>
              <Text className="text-xs text-muted-foreground">{t('Etwa {n} Min.', { n: minutes })}</Text>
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
