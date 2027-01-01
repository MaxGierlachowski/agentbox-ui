// The box's own Chrome in the phone app: a screen of the app (BoxBrowserScreen.tsx, ADR 0059) that holds control while
// it shows. Where it cannot be shown (an app build from before it, a backend that is no agentbox), an honest notice.
import { View } from 'react-native'
import { router } from 'expo-router'
import { Laptop, Maximize2 } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { useBox } from '@/lib/box-api'
import { currentTarget } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { getState, useStore } from '@/lib/store'
import { canShowBoxBrowser } from '@/lib/transport'

const reachable = () => {
  const target = currentTarget()
  return !!target && target.kind !== 'http' && target.kind !== 'origin' && canShowBoxBrowser()
}

/** Whether the owner can sign in there from here; the demo only pretends. */
export const useBoxBrowser = () => {
  const demo = useStore((s) => s.demo)
  const onBox = useStore((s) => s.onBox)
  return demo || (onBox && reachable())
}
/** Showing <BoxBrowser /> takes no control here: the screen holds it while it shows. */
export const useControlWhileShown = () => false
/** The screen covers everything else while it holds control. */
export const useHoldingControl = () => false
/** Opens the browser screen (not in the demo: there is no box behind it). */
export const openBoxBrowser = () => { if (!getState().demo && reachable()) router.push('/box-browser') }

export function BoxBrowser() {
  const { data } = useBox<{ running: boolean }>('browser/status')
  const usable = useBoxBrowser()
  if (!usable) return <View><Notice icon={Laptop} title={t('Das geht am besten am Computer')}><Text className="text-sm">{t('Öffne deine Agentbox dort im Browser. Du findest diesen Schritt in der Einrichtung wieder.')}</Text></Notice></View>
  if (data && !data.running) return <Notice tone="warning" icon={Laptop} title={t('Der Browser deiner Agentbox läuft gerade nicht.')} />
  return (
    <View className="gap-3" testID="box-browser">
      <Text className="text-sm text-muted-foreground">{t('Der Browser deiner Agentbox öffnet sich hier in der App. Melde dich dort wie gewohnt an und tippe auf „Fertig“, wenn du fertig bist. Dein Passwort sieht Ace nicht.')}</Text>
      <Button size="sm" variant="outline" className="self-start" onPress={openBoxBrowser} testID="box-browser-open"><Text>{t('Browser der Agentbox öffnen')}</Text><Icon as={Maximize2} size={14} /></Button>
    </View>
  )
}
