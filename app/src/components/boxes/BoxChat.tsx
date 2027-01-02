// The chat with a connected box: its questions, the oldest on top, and the field to ask something. A question opens
// beside it (BoxThread).
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { MessagesSquare, WifiOff } from 'lucide-react-native'
import type { BoxQuestion, ConnectedBox } from '@shared/boxes'
import { Composer, COMPOSER_PAD_X } from '@/components/Composer'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { Watching } from '@/components/people/Watching'
import { ThreadList, type OlderPages, type ThreadListHandle } from '@/components/thread/ThreadList'
import { EmptyState } from '@/components/ui/empty'
import { Icon } from '@/components/ui/icon'
import { MEASURE, ROW_BLEED, ROW_X, usePage } from '@/components/ui/page'
import { Text } from '@/components/ui/text'
import { askBox, isLocal, loadChat, loadOlder } from '@/lib/box-actions'
import { chatOf, useBoxes } from '@/lib/box-questions'
import { boxProblem } from '@/lib/boxes'
import { dayLabel, hm, t } from '@/lib/i18n'
import { useCan } from '@/lib/me'
import { showQuestion, useNav } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { Face, lastLine, QuestionState, useIsMine } from './parts'

const isToday = (at: number) => new Date(at * 1000).toDateString() === new Date().toDateString()

const QuestionRow = memo(function QuestionRow({ q, box, open }: { q: BoxQuestion; box: ConnectedBox; open: boolean }) {
  const from = q.from
  const side = q.direction === 'out' ? 'here' : 'there'
  const mine = useIsMine(side, from)
  const last = lastLine(q)
  const replies = q.messages.filter((m) => m.type !== 'cancel').length
  return (
    <Pressable
      onPress={() => showQuestion(box.id, q.id)} disabled={isLocal(q.id)} accessibilityRole="button" testID={`question-${q.id}`}
      style={ROW_X}
      className={cn('w-full flex-row gap-3 rounded-lg border border-transparent py-2 web:transition-colors', D && 'px-2', open ? 'border-border bg-muted' : 'active:bg-muted web:hover:bg-muted/50')}
    >
      <Face from={from} size={D ? 32 : 28} />
      <View className="min-w-0 flex-1 gap-1" style={{ maxWidth: MEASURE }}>
        <View className="flex-row items-baseline gap-2">
          <Text className="text-sm font-semibold">{mine ? t('Du') : from.name}</Text>
          <Text className="shrink text-xs text-muted-foreground" numberOfLines={1}>{side === 'here' ? t('Diese Box') : box.name}</Text>
          <Text className="text-meta tabular-nums text-muted-foreground">{isToday(q.at) ? hm(q.at) : `${dayLabel(q.at)}, ${hm(q.at)}`}</Text>
        </View>
        <Text className={D ? 'text-sm leading-5' : 'text-touch leading-6'} numberOfLines={6}>{q.text}</Text>
        {!!last && <Text className={cn('text-muted-foreground', D ? 'text-dense' : 'text-sm')} numberOfLines={1}>{last}</Text>}
        <View className="flex-row items-center gap-3">
          <QuestionState q={q} box={box} />
          {replies > 0 && <Text className="text-label text-muted-foreground">{replies === 1 ? t('1 Antwort') : t('{n} Antworten', { n: replies })}</Text>}
        </View>
      </View>
    </Pressable>
  )
})

/** Above the field: why a question waits or does not get through. */
function Hint({ text }: { text: string }) {
  return (
    <View className={cn('flex-row items-center gap-2 pt-2', D && 'px-4')} style={D ? undefined : { paddingHorizontal: COMPOSER_PAD_X }} role="status" testID="box-hint">
      <Icon as={WifiOff} size={14} tone="muted-foreground" />
      <Text className="min-w-0 flex-1 text-xs text-muted-foreground">{text}</Text>
    </View>
  )
}
/** In place of the field. */
export function Closed({ children }: { children: string }) {
  return <Text className={cn('py-4 text-center text-sm text-muted-foreground', D && 'px-4')} style={D ? undefined : { paddingHorizontal: COMPOSER_PAD_X }} testID="box-closed">{children}</Text>
}

export function BoxChat({ box }: { box: ConnectedBox }) {
  const all = useBoxes((s) => s.questions)
  const page = useBoxes((s) => s.pages[box.id])
  const openId = useNav((n) => (n.pane.kind === 'question' ? n.pane.id : null))
  const mayAsk = useCan('cards.write')
  const { pad } = usePage()
  const list = useRef<ThreadListHandle>(null)
  // Until its page is there, the store only has the questions the inbox knows: shown, the older ones would come in
  // above them and move the question under the finger. Without a page (no connection), what is known.
  const [tried, setTried] = useState<string | null>(null)
  useEffect(() => { loadChat(box.id).finally(() => setTried(box.id)) }, [box.id])
  const loading = !page && tried !== box.id
  // ThreadList wants the newest row first, it sits right above the field.
  const rows = useMemo(() => chatOf(all, box.id, page).reverse().map((q) => ({ key: q.id, kind: 'question', q })), [all, page, box.id])
  const older = useMemo<OlderPages>(() => ({ more: !!page?.more, loading: !!page?.loading, load: (beforePrepend) => loadOlder(box.id, beforePrepend) }), [page, box.id])
  const ask = async (text: string) => { list.current?.scrollToNewest(); return askBox(box, { text }) }
  return (
    <KeyboardAvoider className="flex-1" enabled={!D} onShow={() => list.current?.scrollToNewest()}>
      <View className="min-h-0 flex-1" testID="box-chat">
        {loading ? null : rows.length || !page
          ? <ThreadList ref={list} rows={rows} padX={pad - ROW_BLEED} older={older} renderRow={({ q }) => <QuestionRow q={q} box={box} open={openId === q.id} />} />
          : <EmptyState icon={MessagesSquare} title={t('Noch keine Fragen')} text={t('Wenn Ace etwas von {box} braucht, erscheint seine Frage hier. Du kannst auch selbst fragen.', { box: box.name })} testID="box-empty" />}
      </View>
      <View className="bg-background" style={{ paddingHorizontal: Math.max(0, pad - COMPOSER_PAD_X) }}>
        {box.state === 'ended' ? <Closed>{t('Diese Verbindung ist beendet. Der Chat bleibt hier zum Lesen.')}</Closed>
          : !mayAsk ? <Watching />
            : box.left.out < 1 ? <Closed>{boxProblem('limit', box.name)!}</Closed>
              : (
                <>
                  {box.outdated ? <Hint text={t('{box} braucht ein Update. Bis dahin kommt nichts an.', { box: box.name })} />
                    : box.online === false && <Hint text={t('{box} ist gerade nicht erreichbar. Deine Frage geht raus, sobald sie wieder da ist.', { box: box.name })} />}
                  <Composer key={box.id} textOnly draftKey={`box:${box.id}`} placeholder={t('{box} fragen …', { box: box.name })} onSend={({ text }) => ask(text)} />
                </>
              )}
      </View>
    </KeyboardAvoider>
  )
}
