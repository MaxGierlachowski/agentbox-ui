// A box whose setup was skipped: every message would fail, so say it and lead to Settings → AI account (agentbox: /api/box/ai).
import { useEffect, useState } from 'react'
import { AppState, View } from 'react-native'
import { router } from 'expo-router'
import { Sparkles } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { useCan } from '@/lib/me'
import { useStore } from '@/lib/store'

export function NoAiBanner() {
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
  const connect = useCan('ai.manage')
  if (!onBox || connected) return null
  return (
    <View className="flex-row items-center gap-2 border-b border-border bg-muted/60 py-1.5 pl-4 pr-2" testID="no-ai">
      <Icon as={Sparkles} size={15} tone="primary" />
      <Text className="flex-1 text-dense">{t('Ace hat noch keine KI und kann nicht antworten.')}</Text>
      {connect && <Button size="sm" onPress={() => router.push('/settings?section=ai')} testID="no-ai-connect"><Text>{t('KI verbinden')}</Text></Button>}
    </View>
  )
}
