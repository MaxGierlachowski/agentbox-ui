// The ways out of a box hosted by Agentbox Cloud to its owner's Agentbox account. Nothing here shows on a self-hosted box.
import { Platform, Pressable, View } from 'react-native'
import { ArrowUpRight, CreditCard, Server, UserRound, Users, type LucideIcon } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { useCloudLinks } from '@/lib/box-cloud'
import { openExternal } from '@/lib/desktop'
import { useMe } from '@/lib/me'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingsGroup } from './parts'

type Page = 'dashboard' | 'access' | 'billing' | 'account'
type AccountPage = { page: Page; url: string; label: string; note: string; icon: LucideIcon }

// Apple and Google do not let a phone app lead to a page where one buys something outside of it.
export const IN_APP = Platform.OS !== 'web'

export function useAccountPages(): AccountPage[] {
  const links = useCloudLinks()
  // Somebody who was invited on the box has no account there.
  const onlyHere = useMe()?.source === 'box'
  if (!links || onlyHere) return []
  const pages: (Omit<AccountPage, 'url'> & { sells?: boolean })[] = [
    { page: 'dashboard', label: t('Agentboxen verwalten'), note: t('Alle deine Boxen, Neustart, Backups, eine weitere anlegen'), icon: Server, sells: true },
    { page: 'access', label: t('Zugriff verwalten'), note: t('Wer welche Box nutzen darf'), icon: Users },
    { page: 'billing', label: t('Abrechnung verwalten'), note: t('Tarif, Rechnungen und Zahlungsmethode'), icon: CreditCard, sells: true },
    { page: 'account', label: t('Konto verwalten'), note: t('Dein Profil und deine Anmeldung'), icon: UserRound },
  ]
  return pages.flatMap(({ sells, ...p }) => {
    const url = links[p.page]
    return url && !(sells && IN_APP) ? [{ ...p, url }] : []
  })
}

/** Under the sections of the wide layout. */
export function AccountNav() {
  const pages = useAccountPages()
  if (!pages.length) return null
  return (
    <View className="gap-0.5 border-t border-border px-3 py-3" testID="settings-account-nav">
      <Text className="px-2.5 pb-1 text-meta font-medium text-muted-foreground">{t('Dein Agentbox Konto')}</Text>
      {pages.map(({ page, url, label, icon }) => (
        <Pressable key={page} accessibilityRole="link" testID={`account-nav-${page}`} onPress={() => openExternal(url)} className={cn('flex-row items-center gap-2.5 rounded-md px-2.5 web:transition-colors web:hover:bg-muted/50', D ? 'h-8' : 'h-10')}>
          <Icon as={icon} size={15} tone="muted-foreground" />
          <Text className="flex-1 text-dense text-muted-foreground">{label}</Text>
          <Icon as={ArrowUpRight} size={13} tone="muted-foreground" />
        </Pressable>
      ))}
    </View>
  )
}

/** The same links as rows: the overview and the list on a phone. */
export function AccountLinks() {
  const pages = useAccountPages()
  if (!pages.length) return null
  return (
    <SettingsGroup
      title={t('Dein Agentbox Konto')}
      description={IN_APP ? t('Alles rund um deine Boxen. Boxen und Abrechnung verwaltest du im Browser.') : t('Alles rund um deine Boxen. Öffnet dein Agentbox Konto.')}
      testID="settings-account"
    >
      {pages.map(({ page, url, label, note, icon }) => (
        <Pressable key={page} accessibilityRole="link" testID={`account-${page}`} onPress={() => openExternal(url)} className="min-h-14 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50">
          <View className="h-8 w-8 items-center justify-center rounded-lg bg-muted"><Icon as={icon} size={16} /></View>
          <View className="min-w-0 flex-1">
            <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{label}</Text>
            <Text className="text-xs text-muted-foreground">{note}</Text>
          </View>
          <Icon as={ArrowUpRight} size={16} tone="muted-foreground" />
        </Pressable>
      ))}
    </SettingsGroup>
  )
}

/** Under a section people could expect more in: what belongs to the account and not to the box. */
export function AccountHint({ section }: { section: string }) {
  const pages = useAccountPages()
  const team = !!useMe()
  const hints: Record<string, { text: string; to: Page[] }> = {
    usage: { text: t('Das hat Ace verbraucht. Was deine Agentbox kostet und deine Rechnungen findest du in deinem Agentbox Konto.'), to: ['billing'] },
    // With a team that is on the box itself, under Members.
    ...(!team && { devices: { text: t('Das sind deine eigenen Geräte. Wer sonst diese Box nutzen darf, legst du in deinem Agentbox Konto fest.'), to: ['access'] } }),
    connection: { text: t('Neustart, Stopp, Backups und Löschen der Box findest du in deinem Agentbox Konto.'), to: ['dashboard', 'billing'] },
    ai: { text: t('Das ist dein Konto bei Claude. Dein Konto bei Agentbox ist ein anderes.'), to: ['account'] },
  }
  const hint = hints[section === 'about' || section === 'health' || section === 'data' ? 'connection' : section]
  const links = pages.filter((p) => hint?.to.includes(p.page))
  if (!links.length) return null
  return (
    <View className="gap-1 rounded-xl border border-primary/25 bg-primary/10 px-4 py-3" testID="account-hint">
      <Text className="text-sm text-muted-foreground">{hint.text}</Text>
      <View className="flex-row flex-wrap gap-x-5">
        {links.map(({ page, url, label }) => (
          <Pressable key={page} accessibilityRole="link" onPress={() => openExternal(url)} className={cn('flex-row items-center gap-1', D ? 'min-h-8' : 'min-h-11')}>
            <Text className="text-sm font-medium text-primary">{label}</Text>
            <Icon as={ArrowUpRight} size={14} tone="primary" />
          </Pressable>
        ))}
      </View>
    </View>
  )
}
