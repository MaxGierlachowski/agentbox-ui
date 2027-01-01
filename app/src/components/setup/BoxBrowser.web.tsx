// The box's own Chrome (streamed at /browser/ on the box), to sign in where Ace should work (ADR 0059):
// - on a page the box serves: in a tab of its own, because pages inside the app may not load anything (ADR 0044). While
//   this shows the owner has control and Ace waits.
// - in the desktop app connected over iroh: in a window of its own (lib/box-browser-desktop.web.ts), which holds control
//   while it is open.
import { useEffect } from 'react'
import { View } from 'react-native'
import { AppWindow, ExternalLink, Laptop } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { holdControl } from '@/lib/box-browser'
import { canOpenBoxBrowserWindow, openBoxBrowserWindow, useBoxBrowserWindowOpen } from '@/lib/box-browser-desktop.web'
import { useBox } from '@/lib/box-api'
import { servedByBox } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { getState, useStore } from '@/lib/store'

type Mode = 'tab' | 'window' | null
const mode = (onBox: boolean): Mode => (servedByBox() ? 'tab' : onBox && canOpenBoxBrowserWindow() ? 'window' : null)
const useMode = () => mode(useStore((s) => s.onBox))

/** Whether the owner can sign in there from here; the demo only pretends. */
export const useBoxBrowser = () => {
  const demo = useStore((s) => s.demo)
  return useMode() !== null || demo
}
/** Call it in the click itself, or the browser blocks the tab. */
export const openBoxBrowser = () => {
  const m = mode(getState().onBox)
  if (m === 'tab') window.open('/browser/', 'agentbox-browser')
  else if (m === 'window' && !getState().demo) void openBoxBrowserWindow()
}
/** Showing <BoxBrowser /> itself takes control (the tab); the window holds it on its own. */
export const useControlWhileShown = () => useMode() !== 'window'
/** The window is open: the owner has control from here. */
export const useHoldingControl = useBoxBrowserWindowOpen

export function BoxBrowser() {
  const { data } = useBox<{ running: boolean }>('browser/status')
  const usable = useBoxBrowser()
  const m = useMode()
  useEffect(() => (usable && m !== 'window' ? holdControl() : undefined), [usable, m])
  if (!usable) return <Notice icon={Laptop} title={t('Das geht am besten am Computer')}><Text className="text-sm">{t('Öffne deine Agentbox dort im Browser. Du findest diesen Schritt in der Einrichtung wieder.')}</Text></Notice>
  if (data && !data.running) return <Notice tone="warning" icon={Laptop} title={t('Der Browser deiner Agentbox läuft gerade nicht.')} />
  const window_ = m === 'window'
  return (
    <View className="gap-3" testID="box-browser">
      <Text className="text-sm text-muted-foreground">{window_
        ? t('Der Browser deiner Agentbox öffnet sich in einem eigenen Fenster. Melde dich dort wie gewohnt an und schließ das Fenster, wenn du fertig bist. Dein Passwort sieht Ace nicht.')
        : t('Der Browser deiner Agentbox ist in einem eigenen Tab. Melde dich dort wie gewohnt an und komm dann hierher zurück. Dein Passwort sieht Ace nicht.')}</Text>
      <Button size="sm" variant="outline" className="self-start" onPress={openBoxBrowser} testID="box-browser-open"><Text>{t('Browser der Agentbox öffnen')}</Text><Icon as={window_ ? AppWindow : ExternalLink} size={14} /></Button>
    </View>
  )
}
