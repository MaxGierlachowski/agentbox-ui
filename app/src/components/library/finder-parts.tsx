// The small parts of the Finder: a row, who vouches for an entry, how a connection is doing, and folded details.
import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronDown, ChevronRight, ShieldCheck, UserRound, UsersRound, type LucideIcon } from 'lucide-react-native'
import { Mark } from '@/components/setup/kit'
import { BRANDS } from '@/components/setup/brands'
import { StatusDot } from '@/components/status'
import { Icon } from '@/components/ui/icon'
import { SectionLabel } from '@/components/ui/section-label'
import { Text } from '@/components/ui/text'
import type { Tone } from '@/components/ui/tone'
import type { Connection, Trust } from '@/lib/finder'
import { lang, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'

// "mcp.google-calendar" → "googlecalendar"
const brandOf = (id: string) => { const name = id.replace(/^(mcp|skill|cli)\./, '').replace(/^postgres$/, 'postgresql').replace(/-/g, ''); return BRANDS[name] ? name : undefined }
export const EntryMark = ({ id, icon }: { id: string; icon: LucideIcon }) => <Mark brand={brandOf(id)} icon={icon} size={D ? 32 : 36} />

export function Group({ title, right, children, testID }: { title?: string; right?: ReactNode; children: ReactNode; testID?: string }) {
  return (
    <View className="gap-1" testID={testID}>
      {(!!title || !!right) && <View className="min-h-6 flex-row items-center gap-2">{!!title && <SectionLabel className="flex-1">{title}</SectionLabel>}{right}</View>}
      {children}
    </View>
  )
}

/** An entry: all of it but its button opens the details. */
export function Row({ mark, title, note, meta, button, onPress, testID }: { mark: ReactNode; title: string; note?: ReactNode; meta?: ReactNode; button?: ReactNode; onPress: () => void; testID?: string }) {
  return (
    <View className="flex-row items-center gap-2 rounded-lg web:hover:bg-accent/50" testID={testID}>
      <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} className="min-h-14 min-w-0 flex-1 flex-row items-center gap-3 py-2 pl-1 active:opacity-70">
        {mark}
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-0.5"><Text className={cn('shrink font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{title}</Text>{meta}</View>
          {typeof note === 'string' ? !!note && <Text className="text-xs leading-4 text-muted-foreground" numberOfLines={2}>{note}</Text> : note}
        </View>
        {!button && <Icon as={ChevronRight} size={16} tone="muted-foreground" />}
      </Pressable>
      {!!button && <View className="shrink-0 pr-1">{button}</View>}
    </View>
  )
}

const TRUST: Record<Trust, { icon: LucideIcon; text: () => string }> = {
  verified: { icon: ShieldCheck, text: () => t('Geprüft@@finder') },
  community: { icon: UsersRound, text: () => t('Aus der Community') },
  own: { icon: UserRound, text: () => t('Von dir') },
}
export function TrustMark({ trust }: { trust: Trust }) {
  const { icon, text } = TRUST[trust]
  return (
    <View className="flex-row items-center gap-1" testID={`trust-${trust}`}>
      <Icon as={icon} size={12} tone={trust === 'verified' ? 'success' : trust === 'community' ? 'warning' : 'muted-foreground'} />
      <Text className={cn('text-meta', trust === 'community' ? 'text-warning-foreground' : 'text-muted-foreground')}>{text()}</Text>
    </View>
  )
}
export const Installs = ({ count }: { count: number }) => (
  <Text className="text-meta text-muted-foreground">{t('{n} mal installiert', { n: new Intl.NumberFormat(lang, { notation: 'compact' }).format(count) })}</Text>
)

export const STATE: Record<Connection['state'], { tone: Tone; text: () => string }> = {
  connected: { tone: 'success', text: () => t('Verbunden') },
  login: { tone: 'warning', text: () => t('Anmeldung fehlt') },
  key: { tone: 'warning', text: () => t('Schlüssel fehlt') },
  error: { tone: 'danger', text: () => t('Antwortet nicht') },
  checking: { tone: 'default', text: () => t('Wird geprüft …') },
}
export function StateMark({ state }: { state: Connection['state'] }) {
  const { tone, text } = STATE[state]
  return <View className="flex-row items-center gap-1.5" testID={`state-${state}`}><StatusDot tone={tone} /><Text className="text-xs text-muted-foreground">{text()}</Text></View>
}

/** Technical things, out of the way until somebody asks for them. */
export function Folded({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <View className="gap-2" testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} onPress={() => setOpen(!open)} className="min-h-8 flex-row items-center gap-1 self-start">
        <Icon as={open ? ChevronDown : ChevronRight} size={14} tone="muted-foreground" /><Text className="text-sm text-muted-foreground">{title}</Text>
      </Pressable>
      {open && children}
    </View>
  )
}
/** `long`: an address or a checksum, broken anywhere so it stays inside a narrow dialog. */
export const Fact = ({ label, value, long }: { label: string; value: string | null; long?: boolean }) => !value ? null : (
  <View className="flex-row gap-3"><Text className="w-28 shrink-0 text-xs text-muted-foreground">{label}</Text><Text selectable className={long ? 'min-w-0 flex-1 text-xs web:break-all' : 'min-w-0 flex-1 text-xs'}>{value}</Text></View>
)
