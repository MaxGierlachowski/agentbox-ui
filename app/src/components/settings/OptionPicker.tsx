// One of several options: a menu below the button (desktop), a bottom sheet (touch).
import { useRef, useState, type ComponentRef } from 'react'
import { ScrollView, View, useWindowDimensions } from 'react-native'
import { Check, ChevronDown, type LucideIcon } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { BottomSheet, SheetItem, SheetTitle } from '@/components/ui/bottom-sheet'
import { openMenu } from '@/lib/menu'
import { t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'

type Option = { id: string; name: string; hint?: string }

export function OptionPicker({ label, options, value, onChange, icon, testID }: { label: string; options: Option[]; value: string | undefined; onChange: (id: string) => void; icon: LucideIcon; testID: string }) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [sheet, setSheet] = useState(false)
  const { height } = useWindowDimensions()
  const current = options.find((o) => o.id === value)
  const pick = (id: string) => { setSheet(false); if (id !== value) onChange(id) }
  const open = () => {
    if (!D) { setSheet(true); return }
    ref.current?.measureInWindow((x, y, w, h) => openMenu(options.map(({ id, name, hint }) => ({ id, text: name, checked: id === value, ...(hint ? { detail: hint } : {}) })), { x: x + w, y: y + h + 4, align: 'right', width: 280 }, pick))
  }
  return (
    <View ref={ref} collapsable={false}>
      <Button variant="outline" size="sm" onPress={open} accessibilityRole="combobox" aria-expanded={sheet} accessibilityLabel={label} className="max-w-60 justify-between" testID={testID}>
        <Text className="shrink" numberOfLines={1}>{current?.name || t('Bitte wählen')}</Text>
        <Icon as={ChevronDown} size={14} tone="muted-foreground" />
      </Button>
      {!D && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)} testID={`${testID}-sheet`}>
          <SheetTitle>{label}</SheetTitle>
          <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
            {options.map((o) => <SheetItem key={o.id} icon={o.id === value ? Check : icon} label={o.name} hint={o.hint} selected={o.id === value} onPress={() => pick(o.id)} testID={`${testID}-${o.id}`} />)}
          </ScrollView>
        </BottomSheet>
      )}
    </View>
  )
}
