// The detail header's "open as" button (ADR 0045): a menu with Side / Pop-over / Full screen, the current one ticked.
// Only in the wide layout (embedded details); the choice applies at once and to every detail on this device.
import { useRef, type ComponentRef } from 'react'
import { View } from 'react-native'
import { AppWindow, Maximize, PanelRight } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { openMenu } from '@/lib/menu'
import { setDetailMode, useDetailMode, type DetailMode } from '@/lib/detail-mode'
import { t } from '@/lib/i18n'

export const DETAIL_MODE_ICON = { side: PanelRight, popover: AppWindow, full: Maximize } as const
export const detailModeLabel = (m: DetailMode) => (m === 'side' ? t('Seitlich') : m === 'popover' ? t('Pop-over') : t('Vollbild'))

export function DetailModeButton() {
  const mode = useDetailMode()
  const ref = useRef<ComponentRef<typeof View>>(null)
  const open = () => ref.current?.measureInWindow((x, y, w, h) => openMenu(
    [
      { id: 'header', text: t('Öffnen als'), header: true },
      ...(['side', 'popover', 'full'] as const).map((m) => ({ id: m, text: detailModeLabel(m), checked: m === mode })),
    ],
    { x: x + w, y: y + h, align: 'right' },
    (id) => setDetailMode(id as DetailMode),
  ))
  return (
    <View ref={ref} collapsable={false}>
      <Button variant="ghost" size="icon-sm" onPress={open} accessibilityLabel={t('Öffnen als')} testID="detail-mode" {...({ dataSet: { tip: `${t('Öffnen als')}: ${detailModeLabel(mode)}` } } as object)}>
        <Icon as={DETAIL_MODE_ICON[mode]} size={16} />
      </Button>
    </View>
  )
}
