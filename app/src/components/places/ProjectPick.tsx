// Which project a group of settings is about: a few as chips, many as a list with a search.
import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { Check, ChevronDown } from 'lucide-react-native'
import { DEFAULT_PROJECT, type Project } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { foldersText } from '@/lib/short-path'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'

const MAX_CHIPS = 5
const nameOf = (p: Project) => (p.id === DEFAULT_PROJECT ? t('Standard') : p.name)

export function ProjectPick({ projects, value, onChange, testID = 'labels' }: { projects: Project[]; value?: Project; onChange: (id: string) => void; testID?: string }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  if (projects.length <= MAX_CHIPS) {
    return (
      <View className="flex-row flex-wrap gap-1.5" accessibilityRole="radiogroup" accessibilityLabel={t('Projekt')}>
        {projects.map((p) => {
          const on = p.id === value?.id
          return (
            <Pressable key={p.id} onPress={() => onChange(p.id)} accessibilityRole="radio" aria-checked={on} testID={`${testID}-project-${p.name}`}
              className={cn('max-w-full justify-center rounded-full border px-3', D ? 'h-7' : 'h-10', on ? 'border-primary bg-primary/10' : 'border-border web:hover:bg-muted/50')}>
              <Text className={cn(D ? 'text-xs' : 'text-dense', on ? 'font-medium text-primary-text' : 'text-muted-foreground')} numberOfLines={1}>{nameOf(p)}</Text>
            </Pressable>
          )
        })}
      </View>
    )
  }
  const wanted = search.trim().toLowerCase()
  const found = projects.filter((p) => `${nameOf(p)} ${p.folders?.join(' ') ?? p.folder ?? ''}`.toLowerCase().includes(wanted))
  const current = value ? nameOf(value) : t('Projekt wählen')
  const pick = (id: string) => { setOpen(false); setSearch(''); onChange(id) }
  return (
    <View className="overflow-hidden rounded-lg border border-border">
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityLabel={`${t('Projekt')}: ${current}`} aria-expanded={open} testID={`${testID}-project`}
        className={cn('flex-row items-center gap-2 px-3 web:hover:bg-muted/50', D ? 'min-h-9' : 'min-h-12')}>
        <Text className="min-w-0 flex-1 text-sm font-medium" numberOfLines={1}>{current}</Text>
        <Icon as={ChevronDown} size={14} tone="muted-foreground" style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open && (
        <View className="border-t border-border">
          <View className="p-2"><Input value={search} onChangeText={setSearch} autoFocus={D} placeholder={t('Projekt suchen')} accessibilityLabel={t('Projekt suchen')} autoCapitalize="none" autoCorrect={false} testID={`${testID}-project-search`} /></View>
          <ScrollView className="max-h-72" keyboardShouldPersistTaps="handled" nestedScrollEnabled>
            {found.map((p) => (
              <Pressable key={p.id} onPress={() => pick(p.id)} accessibilityRole="button" accessibilityState={{ selected: p.id === value?.id }} testID={`${testID}-project-${p.name}`}
                className={cn('flex-row items-center gap-2 px-3 py-1.5 active:bg-muted web:hover:bg-muted/50', !D && 'min-h-12')}>
                <View className="min-w-0 flex-1">
                  <Text className="text-sm" numberOfLines={1}>{nameOf(p)}</Text>
                  {!!p.folder && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{foldersText(p)}</Text>}
                </View>
                {p.id === value?.id && <Icon as={Check} size={14} tone="primary" />}
              </Pressable>
            ))}
            {!found.length && <Text className="px-3 pb-3 text-xs text-muted-foreground">{t('Kein Projekt gefunden')}</Text>}
          </ScrollView>
        </View>
      )}
    </View>
  )
}
