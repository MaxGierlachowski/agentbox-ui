// The setup's widgets in the settings: the same ones as in the chat with Ace and on the cards' pages.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Problem } from '@/components/setup/kit'
import { usePartOf } from '@/components/setup/parts'
import { SETUP_WIDGETS } from '@/components/setup/widgets'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { loadSetup, useSetup, type SetupId } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingsGroup } from '../parts'

/** Open while the part is not set up, else behind a row; it stays until its owner is through with it. `onChange`: the box
 *  knows something new about the part, also while the widget is still open. `start`: open, whatever the setup last said. */
export function SetupWidget({ id, label, start, onChange }: { id: SetupId; label: string; start?: boolean; onChange: () => void }) {
  const area = useSetup()?.areas.find((a) => a.id === id)
  const [open, setOpen] = useState(start)
  useEffect(() => { if (area && open === undefined) setOpen(!area.done) }, [area, open])
  const now = area && JSON.stringify(area)
  const before = useRef(now)
  useEffect(() => {
    if (before.current && now !== before.current) onChange()
    before.current = now
  }, [now])
  const Widget = SETUP_WIDGETS[id]
  const { icon, why } = usePartOf()(id)
  if (!open) {
    return (
      <SettingsGroup>
        <Pressable accessibilityRole="button" onPress={() => setOpen(true)} className="min-h-14 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50" testID={`work-open-${id}`}>
          <Icon as={icon} size={17} tone="muted-foreground" />
          <Text className={cn('flex-1 font-medium', D ? 'text-dense' : 'text-touch')}>{label}</Text>
          <Icon as={ChevronRight} size={16} tone="muted-foreground" />
        </Pressable>
      </SettingsGroup>
    )
  }
  return (
    <View className="gap-3" testID={`work-widget-${id}`}>
      <Note>{why}</Note>
      <View className="rounded-xl border border-border bg-card p-4"><Widget action={t('Fertig')} onDone={() => { setOpen(false); loadSetup(); onChange() }} /></View>
      {area?.done && <Button size="sm" variant="ghost" className="self-start" onPress={() => setOpen(false)} testID={`work-close-${id}`}><Text className="text-muted-foreground">{t('Schließen')}</Text></Button>}
    </View>
  )
}

export const Note = ({ children }: { children: ReactNode }) => <Text className="px-1 text-sm text-muted-foreground">{children}</Text>

/** Before a page has its data. */
export function Waiting({ error, reload }: { error?: string; reload: () => void }) {
  return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Text className="text-sm text-muted-foreground">{t('Lädt …')}</Text>
}
