// Tasks to start with in a new chat: from the owner's repos, and for the work the box is set up for (agentbox:
// /api/box/ideas). A tap fills in the message and picks its project, nothing is sent. Without an agentbox box: nothing.
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { DEFAULT_PROJECT } from '@shared/types'
import { projectName } from '@/components/places/Places'
import { Text } from '@/components/ui/text'
import { api } from '@/lib/connection'
import { ideasFor, type Idea } from '@/lib/first-tasks'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { useEdge } from '@/components/ui/page'

/**
 * `text`: what the message says. An own text is never replaced, another idea is.
 * `row` (phone): one row to swipe, low enough to stay above the keyboard; it leaves once an own text is written.
 */
export function Ideas({ text, onPick, row }: { text: string; onPick: (idea: Idea) => void; row?: boolean }) {
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const places = useStore((s) => s.places)
  // The row (the phone's new chat) on the page edge; with a mouse px-4.
  const edge = useEdge(row)
  const [general, setGeneral] = useState<string[]>([])
  useEffect(() => {
    if (!onBox) return
    // A box before this feature answers 404.
    api<{ json: { ideas: string[] } }>('/api/box/ideas').then((r) => setGeneral(r.json.ideas), () => {})
  }, [onBox])
  const ideas = useMemo(() => ideasFor(places?.projects ?? [], general.map((idea) => ({ text: idea, project: DEFAULT_PROJECT })), t), [places, general])
  if (!onBox || !ideas.length) return null
  const own = !!text && !ideas.some((i) => i.text === text)
  if (row && own) return null
  const title = ideas.some((i) => i.project !== DEFAULT_PROJECT) ? t('Ideen aus deinen Projekten') : t('Ideen zum Starten')
  const cards = ideas.map((idea) => (
    <Pressable key={idea.text} disabled={own} onPress={() => onPick(idea)} accessibilityRole="button" aria-pressed={idea.text === text} className={cn('rounded-lg border px-3 py-2', row ? 'w-60 justify-between gap-1' : 'min-h-11 flex-row items-center gap-3 md:min-h-9', idea.text === text ? 'border-primary bg-primary/10' : 'border-border active:bg-accent web:hover:bg-accent')}>
      <Text className={cn('text-sm', !row && 'min-w-0 flex-1')} numberOfLines={3}>{idea.text}</Text>
      {!!places && <Text className={cn('text-xs text-muted-foreground', !row && 'max-w-[35%]')} numberOfLines={1}>{projectName(places.projects.find((p) => p.id === idea.project)?.name ?? '', idea.project)}</Text>}
    </Pressable>
  ))
  return (
    <View className={cn('gap-1.5', row && 'pb-3', own && 'opacity-50')} testID="ideas">
      <Text className={cn('text-xs font-medium text-muted-foreground', row ? (edge ? '' : 'px-4') : 'px-1')} style={edge}>{title}</Text>
      {row
        ? <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" className="grow-0" contentContainerClassName={cn('gap-2', !edge && 'px-4')} contentContainerStyle={edge}>{cards}</ScrollView>
        : cards}
    </View>
  )
}
