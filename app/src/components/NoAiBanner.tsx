// A box whose setup was skipped: every message would fail, so say it and lead to the setup (agentbox: /api/box/ai).
import { useEffect, useState } from 'react'
import { AppState, Linking, View } from 'react-native'
import { Sparkles } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { api, currentTarget } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { showSetup, useProto } from '@/proto/state'

export function NoAiBanner() {
  const missing = useProto((s) => s.open.ai !== 'done')
  if (!missing) return null
  return (
    <View className="flex-row items-center gap-2 border-b border-border bg-muted/60 py-1.5 pl-4 pr-2" testID="no-ai">
      <Icon as={Sparkles} size={15} tone="primary" />
      <Text className="flex-1 text-dense">Ace has no AI account yet and cannot answer.</Text>
      <Button size="sm" onPress={() => showSetup('ai')}><Text>Connect Claude</Text></Button>
    </View>
  )
}
export function RealNoAiBanner() {
  const onBox = useStore((s) => s.auth === 'ok' && s.backend?.install === 'agentbox')
  const [connected, setConnected] = useState(true)
  useEffect(() => {
    if (!onBox) return
    // A box before this feature answers 404.
    const load = () => api<{ json: { connected: boolean } }>('/api/box/ai').then((r) => setConnected(r.json.connected), () => {})
    load()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') load() })
    return () => sub.remove()
  }, [onBox])
  if (!onBox || connected) return null
  // Only a page served by the box shares its address with the setup.
  const served = currentTarget()?.kind === 'origin'
  return (
    <View className="flex-row items-center gap-2 border-b border-border bg-muted/60 py-1.5 pl-4 pr-2" testID="no-ai">
      <Icon as={Sparkles} size={15} tone="primary" />
      <Text className="flex-1 text-dense">{served ? t('Ace hat noch keine KI und kann nicht antworten.') : t('Ace hat noch keine KI. Schließe die Einrichtung deiner Box im Browser ab.')}</Text>
      {served && <Button size="sm" onPress={() => Linking.openURL('/onboarding/')}><Text>{t('KI verbinden')}</Text></Button>}
    </View>
  )
}
