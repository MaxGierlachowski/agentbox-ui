// What the box's browser screen shows over (or instead of) the page (BoxBrowserScreen.tsx): never a white page.
import { ActivityIndicator, View } from 'react-native'
import { CircleAlert, Laptop, Lock, WifiOff } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import type { BrowserState } from '@/lib/box-browser-state'
import { t } from '@/lib/i18n'

/** Never a white page: what is going on instead, and a way on. */
export function Cover({ state, onRetry, onClose }: { state: BrowserState; onRetry: () => void; onClose: () => void }) {
  const text = {
    starting: t('Der Browser deiner Agentbox wird geöffnet …'),
    ready: '',
    lost: t('Die Verbindung zum Browser deiner Agentbox ist weg.'),
    stopped: t('Der Browser deiner Agentbox läuft gerade nicht.'),
    forbidden: t('Du darfst den Browser dieser Agentbox nicht benutzen.'),
    offline: t('Deine Agentbox ist gerade nicht erreichbar. Versuch es gleich noch einmal.'),
  }[state]
  const icon = { starting: Laptop, ready: Laptop, lost: WifiOff, stopped: CircleAlert, forbidden: Lock, offline: WifiOff }[state]
  return (
    <View className="absolute inset-0 items-center justify-center gap-4 bg-zinc-950 p-8" role="status" testID={`box-browser-${state}`}>
      {state === 'starting' ? <ActivityIndicator color="#a1a1aa" /> : <Icon as={icon} size={28} color="rgba(255,255,255,0.7)" />}
      <Text className="text-center text-sm text-white/80">{text}</Text>
      {state !== 'starting' && state !== 'forbidden' && (
        <Button variant="secondary" size="sm" onPress={onRetry} testID="box-browser-retry"><Text>{t('Nochmal versuchen')}</Text></Button>
      )}
      {state === 'forbidden' && <Button variant="secondary" size="sm" onPress={onClose}><Text>{t('Schließen')}</Text></Button>}
    </View>
  )
}
