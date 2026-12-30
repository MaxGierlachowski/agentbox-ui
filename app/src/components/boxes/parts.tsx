// Small pieces of the chat with a connected box, the same in the list, the thread, a card and the inbox.
import { View } from 'react-native'
import type { BoxMessage, BoxQuestion, ConnectedBox } from '@shared/boxes'
import { AceSphere } from '@/components/ace/AceSphere'
import { PersonAvatar } from '@/components/people/PersonAvatar'
import { Text } from '@/components/ui/text'
import { questionState, type BoxTone } from '@/lib/boxes'
import { t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { usePerson } from '@/lib/people'
import { cn } from '@/lib/utils'

export type From = BoxMessage['from']
/** Written by the person here, for whom it is "Du". */
export function useIsMine(side: BoxMessage['side'], from: From) {
  const me = useMe()
  return side === 'here' && from.kind === 'person' && (!me || from.id === me.id)
}

/** The question or message in words; a decision and a refusal say it in a sentence. */
export function sentenceOf(m: BoxMessage): string {
  if (m.type === 'decline') return t('{person} möchte das lieber nicht teilen. Bitte mach ohne weiter.', { person: m.from.name })
  const decision = m.decision && (m.decision === 'yes' ? t('Ja, bitte.') : t('Nein, bitte nicht.'))
  return [decision, m.text].filter(Boolean).join(' ')
}
/** "Anna: Ja, bitte.", the last thing somebody said; null: nobody answered yet. */
export function lastLine(q: BoxQuestion): string | null {
  const last = q.messages.findLast((m) => m.type !== 'cancel')
  return last ? `${last.from.name}: ${sentenceOf(last)}` : null
}

export function Face({ from, size }: { from: From; size: number }) {
  const person = usePerson(from.id)
  return from.kind === 'ace' ? <AceSphere size={size} /> : <PersonAvatar person={{ name: from.name, color: person?.color ?? 'blue' }} size={size} label="" />
}

const DOT: Record<BoxTone, string> = { info: 'bg-info', warning: 'bg-warning', success: 'bg-success', neutral: 'bg-neutral' }
const TEXT: Record<BoxTone, string> = { info: 'text-info-foreground', warning: 'text-warning-foreground', success: 'text-muted-foreground', neutral: 'text-muted-foreground' }
const NOBODY = { name: '', person: null }
/** Where the question is: a dot and two or three words. */
export function QuestionState({ q, box }: { q: BoxQuestion; box: ConnectedBox | undefined }) {
  const { text, tone } = questionState(q, box ?? NOBODY)
  return (
    <View className="shrink-0 flex-row items-center gap-1.5">
      <View className={cn('h-2 w-2 rounded-full', DOT[tone])} />
      <Text className={cn('text-label', TEXT[tone])} testID="question-state">{text}</Text>
    </View>
  )
}
