// The box's own Chrome (streamed at /browser/ next to the app), to sign in where Ace should work: in a tab of its own,
// because pages inside the app may not load anything (ADR 0044). While this shows the owner has control and Ace waits.
import { useEffect } from 'react'
import { View } from 'react-native'
import { ExternalLink, Laptop } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { boxPost, useBox } from '@/lib/box-api'
import { servedByBox } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'

/** The box takes control back after 15 minutes. */
const RENEW_MS = 5 * 60_000

/** Whether the owner can sign in there from here; the demo only pretends. */
export const useBoxBrowser = () => useStore((s) => s.demo) || servedByBox()
/** Call it in the click itself, or the browser blocks the tab. */
export const openBoxBrowser = () => { if (servedByBox()) window.open('/browser/', 'agentbox-browser') }

export function BoxBrowser() {
  const { data } = useBox<{ running: boolean }>('browser/status')
  const usable = useBoxBrowser()
  useEffect(() => {
    if (!usable) return
    const lock = (locked: boolean) => { boxPost('browser/setLock', { locked }).catch(() => {}) }
    lock(true)
    const timer = setInterval(() => lock(true), RENEW_MS)
    return () => { clearInterval(timer); lock(false) }
  }, [usable])
  if (!usable) return <Notice icon={Laptop} title={t('Das geht am besten am Computer')}><Text className="text-sm">{t('Öffne deine Agentbox dort im Browser. Du findest diesen Schritt in der Einrichtung wieder.')}</Text></Notice>
  if (data && !data.running) return <Notice tone="warning" icon={Laptop} title={t('Der Browser deiner Agentbox läuft gerade nicht.')} />
  return (
    <View className="gap-3" testID="box-browser">
      <Text className="text-sm text-muted-foreground">{t('Der Browser deiner Agentbox ist in einem eigenen Tab. Melde dich dort wie gewohnt an und komm dann hierher zurück. Dein Passwort sieht Ace nicht.')}</Text>
      <Button size="sm" variant="outline" className="self-start" onPress={openBoxBrowser} testID="box-browser-open"><Text>{t('Browser der Agentbox öffnen')}</Text><Icon as={ExternalLink} size={14} /></Button>
    </View>
  )
}
