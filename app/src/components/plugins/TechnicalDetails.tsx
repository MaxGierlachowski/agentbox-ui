// A folded part for people who know what is behind a feature: commands, addresses, names of components.
import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

export function TechnicalDetails({ children, testID }: { children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <View className="gap-2">
      <Pressable onPress={() => setOpen(!open)} className="min-h-8 flex-row items-center gap-1 self-start" accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} testID={testID}>
        <Icon as={open ? ChevronDown : ChevronRight} size={14} tone="muted-foreground" />
        <Text className="text-xs text-muted-foreground">{t('Technische Details')}</Text>
      </Pressable>
      {open && children}
    </View>
  )
}
