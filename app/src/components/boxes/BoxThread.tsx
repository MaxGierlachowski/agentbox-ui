// One question of a connected box with everything said about it: who said it, on which box, a person or Ace, and what the
// person here can do. A screen on the phone (app/question/[id].tsx), the right half of the split view in the wide layout.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowLeft, ShieldCheck, SquareKanban, X, type LucideIcon } from 'lucide-react-native'
import type { BoxMessage, BoxQuestion, ConnectedBox } from '@shared/boxes'
import { Composer, COMPOSER_PAD_X } from '@/components/Composer'
import { DetailModeButton } from '@/components/DetailModeButton'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { Watching } from '@/components/people/Watching'
import { SyncBar } from '@/components/SyncBar'
import { ThreadList, type ThreadListHandle } from '@/components/thread/ThreadList'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty'
import { Icon } from '@/components/ui/icon'
import { MEASURE } from '@/components/ui/page'
import { Text } from '@/components/ui/text'
import { loadQuestion, withdrawQuestion, writeToBox } from '@/lib/box-actions'
import { useBox, useBoxes } from '@/lib/box-questions'
import { confirm } from '@/lib/confirm'
import { hm, t } from '@/lib/i18n'
import { closeQuestion, showCardOf } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { HEADER_ICON, glyphEdge, useChatPad } from '@/components/ui/page'
import { isWebDesktop as D } from '@/lib/web-input'
import { AceWorking } from './AceWorking'
import { BoxAnswer, needsAnswer } from './BoxAnswer'
import { Closed } from './BoxChat'
import { Face, QuestionState, sentenceOf, useIsMine, type From } from './parts'

/** Why this counts as an answer: who sent, released, decided or refused it. */
function reasonOf(m: BoxMessage): string | null {
  if (m.type === 'decline') return t('Abgelehnt von {person}', { person: m.from.name })
  if (m.decision) return t('Entschieden von {person}', { person: m.from.name })
  if (!m.by) return null
  return m.released ? t('Beantwortet aus dem, was {person} freigegeben hat', { person: m.by }) : t('Freigegeben von {person}', { person: m.by })
}

type Said = { id: string; at: number; side: 'here' | 'there'; from: From; text: string; reason: string | null; delivery?: BoxMessage['delivery'] }
function Message({ m, box }: { m: Said; box: string }) {
  const mine = useIsMine(m.side, m.from)
  const body = cn('text-foreground', D ? 'text-sm leading-5' : 'text-touch leading-6')
  const foot = (
    <>
      {!!m.reason && <Note icon={ShieldCheck}>{m.reason}</Note>}
      {m.delivery === 'waiting' && <Note>{t('Geht raus, sobald {box} erreichbar ist', { box })}</Note>}
      {m.delivery === 'failed' && <Text className="text-xs text-destructive">{t('{box} hat die Nachricht nicht angenommen', { box })}</Text>}
    </>
  )
  if (mine) {
    return (
      <View className="items-end gap-1" testID="box-message">
        <View className="max-w-[85%] rounded-2xl rounded-br-md border border-border/60 bg-muted px-3.5 py-2">
          <Text selectable className={body}>{m.text}</Text>
          <Text className="mt-1 text-right text-meta text-muted-foreground">{hm(m.at)}</Text>
        </View>
        {foot}
      </View>
    )
  }
  return (
    <View className="flex-row gap-3" testID="box-message">
      <Face from={m.from} size={28} />
      <View className="min-w-0 flex-1 gap-1" style={{ maxWidth: MEASURE }}>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-sm font-semibold">{m.from.name}</Text>
          <Text className="shrink text-xs text-muted-foreground" numberOfLines={1}>{m.side === 'here' ? t('Diese Box') : box}</Text>
          <Badge variant={m.from.kind === 'ace' ? 'info' : 'muted'} size="sm"><Text>{m.from.kind === 'ace' ? t('KI@@box') : t('Person@@box')}</Text></Badge>
          <Text className="text-meta tabular-nums text-muted-foreground">{hm(m.at)}</Text>
        </View>
        <Text selectable className={body}>{m.text}</Text>
        {foot}
      </View>
    </View>
  )
}
function Note({ icon, children }: { icon?: LucideIcon; children: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      {icon && <Icon as={icon} size={12} tone="muted-foreground" />}
      <Text className="shrink text-xs text-muted-foreground">{children}</Text>
    </View>
  )
}
const Line = ({ children }: { children: string }) => <Text className="w-full px-4 text-center text-xs text-muted-foreground" testID="box-line">{children}</Text>

/** What goes on right now, below the last message. */
function Now({ q, box }: { q: BoxQuestion; box: ConnectedBox | undefined }) {
  const name = box?.name ?? ''
  const person = box?.person ?? name
  if (needsAnswer(q)) return <BoxAnswer q={q} box={box} />
  if (q.state === 'working') return <AceWorking label={q.direction === 'out' ? t('Ace auf {box} prüft, was er sagen darf', { box: name }) : t('Ace prüft')} />
  if (q.state === 'cancelled') return <Line>{q.disconnected ? t('Die Verbindung wurde beendet') : t('Die Frage wurde zurückgezogen')}</Line>
  if (q.state === 'expired') return <Line>{t('Die Frage ist abgelaufen')}</Line>
  if (q.waitsFor === 'there' && q.delivery !== 'waiting' && box?.online !== false) return <Line>{t('{person} wurde benachrichtigt', { person })}</Line>
  return null
}

/** Under the thread: the field, or why there is none. */
function Below({ q, box }: { q: BoxQuestion; box: ConnectedBox | undefined }) {
  if (box?.state === 'ended') return <Closed>{t('Diese Verbindung ist beendet. Der Chat bleibt hier zum Lesen.')}</Closed>
  if (!q.waitsFor) return <Closed>{t('Diese Frage ist schon beendet.')}</Closed>
  if (needsAnswer(q)) return null
  if (!q.may.write) return <Watching />
  return <Composer textOnly draftKey={`question:${q.id}`} placeholder={t('An alle in diesem Thread schreiben …')} onSend={({ text }) => writeToBox(q, box?.name ?? '', text)} />
}

export function BoxThread({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const q = useBoxes((s) => s.questions[id])
  const box = useBox(q?.box)
  const connected = useStore((s) => s.auth === 'ok' && s.live)
  const [gone, setGone] = useState(false)
  const insets = useSafeAreaInsets()
  const list = useRef<ThreadListHandle>(null)
  // On a screen of its own: the back arrow's glyph, the title, the line below and the messages on the page's
  // edge (PHONE_EDGE on a phone); beside the board as before.
  const edge = useChatPad(embedded)
  const own = !embedded && !D
  useEffect(() => { if (connected) loadQuestion(id).then((there) => setGone(!there)) }, [id, connected])

  const said = useMemo<Said[]>(() => (q ? [
    { id: q.id, at: q.at, side: q.direction === 'out' ? 'here' : 'there', from: q.from, text: q.text, reason: null, delivery: q.delivery },
    ...q.messages.filter((m) => m.type !== 'cancel').map((m) => ({ ...m, text: sentenceOf(m), reason: reasonOf(m) })),
  ] : []), [q])
  const rows = useMemo(() => [{ key: 'now', kind: 'now' as const }, ...said.map((m) => ({ key: m.id, kind: 'said' as const, m })).reverse()], [said])

  const withdraw = async () => {
    const name = box?.name ?? ''
    if (q && await confirm(t('Frage zurückziehen?'), t('{box} sieht, dass sie nicht mehr gebraucht wird.', { box: name }), t('Zurückziehen@@box'))) withdrawQuestion(q, name)
  }
  const frame = (title: string, below: ReactNode, children: ReactNode) => (
    <View className="flex-1 bg-background" testID="box-thread">
      <View className={cn('border-b border-border', embedded ? 'px-2 py-2' : own ? 'pb-2' : 'pb-2 pl-1 pr-3')} style={embedded ? undefined : own ? { paddingTop: insets.top + 2, paddingLeft: glyphEdge(edge), paddingRight: edge } : { paddingTop: insets.top + 2 }}>
        <View className={cn('flex-row gap-1', embedded ? 'items-start' : 'items-center')}>
          {!embedded && <Button variant="ghost" size="icon" style={own ? HEADER_ICON : undefined} onPress={closeQuestion} accessibilityLabel={t('Zurück')}><Icon as={ArrowLeft} /></Button>}
          <Text role="heading" className={cn('min-w-0 flex-1 text-touch font-semibold leading-5', embedded && 'pl-2 pt-1')} numberOfLines={2} selectable>{title}</Text>
          {embedded && <DetailModeButton />}
          {embedded && <Button variant="ghost" size="icon-sm" onPress={closeQuestion} accessibilityLabel={t('Schließen')} {...({ dataSet: { tip: `${t('Schließen')}  Esc` } } as object)}><Icon as={X} size={16} /></Button>}
        </View>
        {below}
      </View>
      {!embedded && <SyncBar />}
      {children}
    </View>
  )
  if (!q) return frame('', null, gone ? <EmptyState title={t('Diese Frage gibt es nicht mehr.')} testID="box-gone" /> : <View className="flex-1 items-center justify-center"><ActivityIndicator /></View>)

  const card = q.card
  const cardId = card?.id
  const title = card?.title || (cardId ? t('Zur Karte@@box') : '')
  const below = (
    // On a screen of its own it starts under the back arrow's glyph: the header pads glyphEdge, this adds the rest.
    <View className={cn('flex-row items-center gap-3', D ? 'min-h-6 px-2' : own ? 'min-h-11' : 'min-h-11 px-3')} style={own ? { paddingLeft: edge - glyphEdge(edge) } : undefined}>
      <QuestionState q={q} box={box} />
      {!!title && (
        <Pressable disabled={!cardId} onPress={() => showCardOf(cardId!)} accessibilityRole={cardId ? 'link' : undefined} className={cn('min-w-0 shrink flex-row items-center gap-1.5', !D && 'min-h-11')} testID="question-card">
          <View className="shrink-0"><Icon as={SquareKanban} size={12} tone="muted-foreground" /></View>
          <Text className={cn('shrink text-label', cardId ? 'text-primary' : 'text-muted-foreground')} numberOfLines={1}>{title}</Text>
        </Pressable>
      )}
      <View className="flex-1" />
      {q.may.cancel && <Button variant="ghost" size="sm" className={own ? '-mr-3' : undefined} onPress={withdraw} testID="question-withdraw"><Text className="text-muted-foreground">{t('Zurückziehen@@box')}</Text></Button>}
    </View>
  )
  return frame(q.text, below, (
    <KeyboardAvoider className="flex-1" enabled={!embedded} restInset={embedded ? 0 : insets.bottom} onShow={() => list.current?.scrollToNewest()}>
      <View className="min-h-0 flex-1">
        <ThreadList ref={list} rows={rows} padX={edge} renderRow={(r) => (r.kind === 'said' ? <Message m={r.m} box={box?.name ?? ''} /> : <Now q={q} box={box} />)} />
      </View>
      <View className="bg-background" style={own ? { paddingHorizontal: Math.max(0, edge - COMPOSER_PAD_X) } : undefined}><Below q={q} box={box} /></View>
    </KeyboardAvoider>
  ))
}
