// The Chat tab's switch between Ace and the connected boxes. Without a connection there is none.
import { ScrollView, View } from 'react-native'
import { Settings } from 'lucide-react-native'
import type { ConnectedBox } from '@shared/boxes'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { HEADER_ICON, usePage } from '@/components/ui/page'
import { isWebDesktop as D } from '@/lib/web-input'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { useBoxes } from '@/lib/box-questions'
import { t } from '@/lib/i18n'
import { isSettingsSection, showBoxChat, showSettings } from '@/lib/nav'

const ACE = 'ace'
/** Connected again, a box has the same name as its ended connection. */
const labelOf = (b: ConnectedBox) => [b.name, b.state === 'ended' ? t('Getrennt@@box') : b.forMe].filter(Boolean).join(' · ')
export function BoxSwitch() {
  const boxes = useBoxes((s) => s.boxes)
  const shown = useBoxes((s) => s.shown)
  if (!boxes.length) return null
  const options = [{ id: ACE, label: 'Ace', testID: 'chat-with-ace' }, ...[...boxes].sort((a, b) => Number(a.state === 'ended') - Number(b.state === 'ended')).map((b) => ({ id: b.id, label: labelOf(b), testID: `chat-with-${b.id}` }))]
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="min-w-0 shrink grow-0" testID="box-switch">
      <Segmented value={shown ?? ACE} options={options} fit onChange={(id) => showBoxChat(id === ACE ? null : id)} />
    </ScrollView>
  )
}

const SECTION: string = 'boxes'
/** Beside the switch while a box's chat is shown: who is in it, and the way to the connection's settings. */
const GEAR = { ...HEADER_ICON, marginRight: -(HEADER_ICON.width - 16) / 2 }

export function BoxBar({ box }: { box: ConnectedBox }) {
  const { size } = usePage()
  return (
    <>
      {size !== 'compact' && <Text className="ml-1 shrink text-xs text-muted-foreground" numberOfLines={1}>{t('Dein Ace und du mit {person} und Ace auf {box}.', { person: box.person ?? '…', box: box.name })}</Text>}
      <View className="flex-1" />
      {isSettingsSection(SECTION) && (
        // Touch: 44 wide, its 16 px glyph on the page edge.
        <Button variant="ghost" size="icon-sm" style={D ? undefined : GEAR} onPress={() => showSettings(SECTION, box.id)} accessibilityLabel={t('Einstellungen der Verbindung')} testID="box-settings" {...({ dataSet: { tip: t('Einstellungen der Verbindung') } } as object)}>
          <Icon as={Settings} size={16} tone="muted-foreground" />
        </Button>
      )}
    </>
  )
}
