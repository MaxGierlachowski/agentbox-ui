// What a card shows of the questions Ace asked other boxes for it: a line on the card, and each question in its chat.
import { useEffect, useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight, MessageCircleQuestion } from 'lucide-react-native'
import type { BoxQuestion } from '@shared/boxes'
import type { Session } from '@shared/types'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { loadCardQuestions } from '@/lib/box-actions'
import { ofCard, useBox, useBoxes } from '@/lib/box-questions'
import { t } from '@/lib/i18n'
import { showQuestion } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { lastLine, QuestionState } from './parts'

/** On a card that waits for another box. */
export function AsksLine({ asks }: { asks: NonNullable<Session['asks']> }) {
  const mine = useBoxes((s) => !!s.questions[asks.question]?.forMe)
  const working = useBoxes((s) => s.questions[asks.question]?.state === 'working')
  const person = asks.person ?? asks.box
  return (
    <Text className={cn(mine ? 'text-warning-foreground' : 'text-muted-foreground', D ? 'text-xs leading-4' : 'text-dense')} numberOfLines={2} testID="card-asks">
      {mine ? t('{person} fragt zurück, wartet auf dich', { person }) : working ? t('Ace hat {box} gefragt', { box: asks.box }) : t('Wartet auf {name}', { name: person })}
    </Text>
  )
}

/** The questions asked for a card, loaded when its chat opens; none while the backend cannot be connected. */
export function useCardQuestions(card: string) {
  const connected = useStore((s) => s.boxes && s.auth === 'ok')
  const questions = useBoxes((s) => s.questions)
  useEffect(() => { if (connected) loadCardQuestions(card) }, [card, connected])
  return useMemo(() => (connected ? ofCard(questions, card) : NONE), [connected, questions, card])
}
const NONE: BoxQuestion[] = []
/** Those asked between two messages, newest first; one from before the first message loaded waits for its page. */
export const askedBetween = (questions: BoxQuestion[], from: number, to: number) => questions.filter((q) => q.at >= from && q.at < to).reverse()

/** In the card's chat, where Ace asked it; opens the question in the box's chat. */
export function CardQuestion({ q }: { q: BoxQuestion }) {
  const box = useBox(q.box)
  const last = lastLine(q)
  return (
    <Pressable onPress={() => showQuestion(q.box, q.id)} accessibilityRole="button" className="flex-row items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 active:bg-muted web:hover:bg-muted/50" testID="card-question">
      <Icon as={MessageCircleQuestion} size={16} tone="muted-foreground" />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className={cn('font-medium', D ? 'text-dense' : 'text-sm')} numberOfLines={3}>{q.text}</Text>
        {!!last && <Text className="text-xs text-muted-foreground" numberOfLines={2}>{last}</Text>}
        {!D && <QuestionState q={q} box={box} />}
      </View>
      {D && <QuestionState q={q} box={box} />}
      <Icon as={ChevronRight} size={16} tone="muted-foreground" />
    </Pressable>
  )
}
