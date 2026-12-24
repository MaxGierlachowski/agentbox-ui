// Settings → About → What's new: every version with what it added, what can be configured since then and what
// it fixed (lib/changelog.ts). The newest is open; a tap opens another one, older versions come on demand.
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { RELEASES, type Line, type Release } from '@/lib/changelog'
import { fullDate, lang, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingsGroup } from './parts'

const RECENT = 5

function Lines({ title, lines }: { title: string; lines?: Line[] }) {
  if (!lines) return null
  return (
    <View className="gap-1.5">
      <Text className="text-xs font-semibold text-muted-foreground">{title}</Text>
      {lines.map(([de, en]) => (
        <View key={en} className="flex-row gap-2">
          <Text className={cn('text-muted-foreground', D ? 'text-dense' : 'text-sm')}>•</Text>
          <Text selectable className={cn('min-w-0 flex-1', D ? 'text-dense' : 'text-sm')}>{lang === 'de' ? de : en}</Text>
        </View>
      ))}
    </View>
  )
}

function ReleaseRow({ release, defaultOpen }: { release: Release; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <View testID={`changelog-${release.version}`}>
      <Pressable
        onPress={() => setOpen(!open)}
        className={cn('flex-row items-center gap-3 px-4 active:bg-accent web:hover:bg-muted/50', D ? 'min-h-12' : 'min-h-14')}
        accessibilityRole="button"
        accessibilityLabel={t('Version {version}', { version: release.version })}
        aria-expanded={open}
      >
        <Text className={cn('flex-1 font-medium', D ? 'text-dense' : 'text-touch')}>{release.version}</Text>
        <Text className="text-xs text-muted-foreground">{fullDate(release.date)}</Text>
        <View style={open ? undefined : { transform: [{ rotate: '-90deg' }] }}><Icon as={ChevronDown} size={14} tone="muted-foreground" /></View>
      </Pressable>
      {open && (
        <View className="gap-4 px-4 pb-4 pt-1">
          <Lines title={t('Neu')} lines={release.added} />
          <Lines title={t('Einstellbar')} lines={release.settings} />
          <Lines title={t('Behoben')} lines={release.fixed} />
        </View>
      )}
    </View>
  )
}

export function ChangelogGroup() {
  const [all, setAll] = useState(false)
  const releases = all ? RELEASES : RELEASES.slice(0, RECENT)
  return (
    <SettingsGroup
      title={t('Was ist neu')}
      testID="changelog"
      footer={!all && (
        <Button variant="ghost" size="sm" className="self-center" onPress={() => setAll(true)} testID="changelog-all">
          <Text>{t('Alle {n} Versionen zeigen', { n: RELEASES.length })}</Text>
        </Button>
      )}
    >
      {releases.map((r, i) => <ReleaseRow key={r.version} release={r} defaultOpen={i === 0} />)}
    </SettingsGroup>
  )
}
