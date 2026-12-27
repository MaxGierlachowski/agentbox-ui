// Tasks to start with in a new chat: from the owner's repos, and for the work the box is set up for (agentbox:
// /api/box/ideas). A tap fills in the message and picks its project, nothing is sent. Without an agentbox box: nothing.
import { useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { DEFAULT_PROJECT } from '@shared/types'
import { projectName } from '@/components/places/Places'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/connection'
import { ideasFor, type Idea } from '@/lib/first-tasks'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/** `text`: what the message says. An own text is never replaced, another idea is. */
export function Ideas({ text, onPick }: { text: string; onPick: (idea: Idea) => void }) {
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const places = useStore((s) => s.places)
  const [general, setGeneral] = useState<string[]>([])
  useEffect(() => {
    if (!onBox) return
    // A box before this feature answers 404.
    api<{ json: { ideas: string[] } }>('/api/box/ideas').then((r) => setGeneral(r.json.ideas), () => {})
  }, [onBox])
  const ideas = useMemo(() => ideasFor(places?.projects ?? [], general.map((idea) => ({ text: idea, project: DEFAULT_PROJECT })), t), [places, general])
  if (!onBox || !ideas.length) return null
  const own = !!text && !ideas.some((i) => i.text === text)
  return (
    <View className={cn('gap-1.5', own && 'opacity-50')} testID="ideas">
      <Text className="px-1 text-xs font-medium text-muted-foreground">{ideas.some((i) => i.project !== DEFAULT_PROJECT) ? t('Ideen aus deinen Projekten') : t('Ideen zum Starten')}</Text>
      {ideas.map((idea) => (
        <Pressable key={idea.text} disabled={own} onPress={() => onPick(idea)} accessibilityRole="button" aria-pressed={idea.text === text} className={cn('min-h-11 flex-row items-center gap-3 rounded-lg border px-3 py-2 md:min-h-9', idea.text === text ? 'border-primary bg-primary/10' : 'border-border active:bg-accent web:hover:bg-accent')}>
          <Text className="min-w-0 flex-1 text-sm" numberOfLines={3}>{idea.text}</Text>
          {!!places && <Text className="max-w-[35%] text-xs text-muted-foreground" numberOfLines={1}>{projectName(places.projects.find((p) => p.id === idea.project)?.name ?? '', idea.project)}</Text>}
        </Pressable>
      ))}
    </View>
  )
}
