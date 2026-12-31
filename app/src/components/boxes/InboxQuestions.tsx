// Questions of connected boxes in the inbox: one that waits for me, answered right there, and one in the history.
import { Pressable, View } from 'react-native'
import { MessageSquareShare } from 'lucide-react-native'
import type { BoxQuestion } from '@shared/boxes'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { arrivedAt, lastFromThere, useBox } from '@/lib/box-questions'
import { hm, relTime, t } from '@/lib/i18n'
import { showQuestion } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { BoxAnswer } from './BoxAnswer'
import { Face, lastLine } from './parts'

export function OpenQuestion({ q }: { q: BoxQuestion }) {
  const box = useBox(q.box)
  // What they said last, also when it answers a question of ours.
  const back = lastFromThere(q)
  const from = back?.from ?? q.from
  const label = t('Im Thread öffnen')
  return (
    <View className="gap-3 rounded-xl border border-border/70 bg-card p-3" testID={`inbox-question-${q.id}`}>
      <View className="flex-row items-center gap-2.5">
        <Face from={from} size={28} />
        <View className="min-w-0 flex-1">
          <Text className={cn('font-medium', D ? 'text-sm' : 'text-touch')} numberOfLines={4}>{back?.text ?? q.text}</Text>
          <Text className={cn('text-muted-foreground', D ? 'text-xs' : 'text-dense')} numberOfLines={2}>{back ? t('{person} zu: {question}', { person: from.name, question: q.text }) : `${from.name}, ${box?.name ?? ''}`}</Text>
        </View>
        <Text className="text-xs tabular-nums text-muted-foreground">{relTime(arrivedAt(q))}</Text>
        <Button variant="ghost" size="icon-sm" onPress={() => showQuestion(q.box, q.id)} accessibilityLabel={label} {...({ dataSet: { tip: label } } as object)}><Icon as={MessageSquareShare} size={14} /></Button>
      </View>
      <BoxAnswer q={q} box={box} />
    </View>
  )
}

export function PastQuestion({ q, className }: { q: BoxQuestion; className: string }) {
  const box = useBox(q.box)
  return (
    <Pressable onPress={() => showQuestion(q.box, q.id)} accessibilityRole="button" className={cn('flex-row items-start gap-3 bg-card px-3 active:bg-muted/60 web:hover:bg-muted/50', D ? 'py-2.5' : 'min-h-14 py-3', className)} testID={`inbox-question-${q.id}`}>
      <Face from={lastFromThere(q)?.from ?? q.from} size={16} />
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-2">
          <Text className={cn('shrink text-foreground/80', D ? 'text-sm' : 'text-touch')} numberOfLines={1}>{q.text}</Text>
          <Text className="shrink-0 text-meta text-muted-foreground">{box?.name}</Text>
          <Text className="ml-auto text-meta tabular-nums text-muted-foreground">{hm(arrivedAt(q))}</Text>
        </View>
        <Text className={cn('mt-0.5 text-muted-foreground', D ? 'text-xs' : 'text-dense')} numberOfLines={2}>{lastLine(q)}</Text>
      </View>
    </Pressable>
  )
}
