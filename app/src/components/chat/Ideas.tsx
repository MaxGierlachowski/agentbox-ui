// Tasks to start with in a new chat, for the work the box is set up for (agentbox: /api/box/ideas).
// A tap fills in the composer, nothing is sent. Without an agentbox box: nothing.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

export function Ideas({ disabled, onPick }: { disabled: boolean; onPick: (text: string) => void }) {
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const [ideas, setIdeas] = useState<string[]>([])
  useEffect(() => {
    if (!onBox) return
    // A box before this feature answers 404.
    api<{ json: { ideas: string[] } }>('/api/box/ideas').then((r) => setIdeas(r.json.ideas), () => {})
  }, [onBox])
  if (!ideas.length) return null
  return (
    <View className={cn('gap-1.5', disabled && 'opacity-50')} testID="ideas">
      <Text className="px-1 pt-1 text-xs text-muted-foreground">{t('Ideen zum Starten')}</Text>
      {ideas.map((idea) => (
        <Pressable key={idea} disabled={disabled} onPress={() => onPick(idea)} accessibilityRole="button" className="min-h-11 justify-center rounded-lg border border-border px-3 py-2 active:bg-accent web:hover:bg-accent md:min-h-9">
          <Text className="text-sm" numberOfLines={2}>{idea}</Text>
        </Pressable>
      ))}
    </View>
  )
}
