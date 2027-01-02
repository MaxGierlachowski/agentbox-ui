// What the person in charge does with a question of another box: send, change or refuse what Ace suggests, decide, or
// answer a question back. The same block in the thread and in the inbox; nobody else gets the suggestion.
import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { Lock } from 'lucide-react-native'
import type { AnswerBox, BoxQuestion, ConnectedBox } from '@shared/boxes'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { answerBox, writeToBox } from '@/lib/box-actions'
import { t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { releaseTexts } from '@/lib/boxes'
import { toast, useCarOffline, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { AceWorking } from './AceWorking'

const SIZE = D ? 'sm' : 'default'
const BODY = D ? 'text-sm' : 'text-touch'

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View role="group" aria-label={title} className="gap-3 rounded-lg border border-l-[3px] border-warning/40 border-l-warning bg-warning/5 p-3" testID="box-answer">
      <Text className="text-sm font-semibold">{title}</Text>
      {children}
    </View>
  )
}
function Private({ children }: { children: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <Icon as={Lock} size={12} tone="muted-foreground" />
      <Text className="shrink text-xs text-muted-foreground">{children}</Text>
    </View>
  )
}
/** A field with "send"; `label` is its name for a screen reader. */
function Reply({ label, text, onText, autoFocus }: { label: string; text: string; onText: (text: string) => void; autoFocus?: boolean }) {
  return <Input multiline autoFocus={autoFocus} value={text} onChangeText={onText} accessibilityLabel={label} placeholder={label} className={cn('max-h-60 bg-background py-2', D ? 'min-h-16' : 'min-h-24')} textAlignVertical="top" />
}
const Row = ({ children }: { children: ReactNode }) => <View className="flex-row flex-wrap items-center gap-2">{children}</View>

/** Whether there is something for this person to do in the question. */
export const needsAnswer = (q: BoxQuestion) => !!q.waitsFor && (q.direction === 'in' ? q.may.answer && q.waitsFor === 'here' : q.forMe)

export function BoxAnswer({ q, box }: { q: BoxQuestion; box: ConnectedBox | undefined }) {
  // A new suggestion starts afresh; what somebody types stays while the question only gets another state.
  return q.draft?.state === 'working'
    ? <AceWorking label={t('Ace prüft')} />
    : <Answer key={`${q.id}:${q.waitsFor}:${q.draft?.state}`} q={q} box={box} />
}

function Answer({ q, box }: { q: BoxQuestion; box: ConnectedBox | undefined }) {
  const name = box?.name ?? ''
  const person = box?.person ?? name
  const suggestion = q.kind === 'question' && q.draft?.state === 'ready' ? q.draft : null
  const [text, setText] = useState(suggestion?.text ?? '')
  const [editing, setEditing] = useState(!suggestion)
  const [asking, setAsking] = useState(false)
  const [release, setRelease] = useState(false)
  const [sending, setBusy] = useState(false)
  const busy = useCarOffline() || sending
  const releases = releaseTexts(useStore((st) => st.boxesSelf))
  const run = async (send: () => Promise<boolean>, done: string) => {
    haptic('success')
    setBusy(true)
    if (await send()) toast(done, 'success')
    setBusy(false)
  }
  const answer = (a: AnswerBox, done: string) => run(() => answerBox(q, name, a), done)
  const said = text.trim()

  if (q.direction === 'out') {
    return (
      <Block title={t('{person} möchte mehr wissen', { person })}>
        <Reply label={t('Deine Antwort@@box')} text={text} onText={setText} />
        <Row><Button size={SIZE} disabled={busy || !said} onPress={() => run(() => writeToBox(q, name, said), t('An {name} gesendet', { name: person }))}><Text>{t('Senden')}</Text></Button></Row>
      </Block>
    )
  }
  const decline = <Button size={SIZE} variant="ghost" disabled={busy} onPress={() => answer({ action: 'decline' }, t('Abgelehnt. Sonst wurde nichts gesendet.'))}><Text className="text-muted-foreground">{t('Ablehnen@@box')}</Text></Button>
  if (q.kind === 'decision') {
    const note = q.draft?.note
    return (
      <Block title={t('Das entscheidest du')}>
        {!!note && <><Text className={BODY}>{note}</Text><Private>{t('Das siehst nur du. Es bleibt auf deiner Box.')}</Private></>}
        {asking ? (
          <>
            <Reply label={t('Was möchtest du wissen?')} text={text} onText={setText} autoFocus />
            <Row>
              <Button size={SIZE} disabled={busy || !said} onPress={() => answer({ action: 'back', text: said }, t('An {name} gesendet', { name: person }))}><Text>{t('Frage senden')}</Text></Button>
              <Button size={SIZE} variant="ghost" disabled={busy} onPress={() => setAsking(false)}><Text>{t('Abbrechen')}</Text></Button>
            </Row>
          </>
        ) : (
          <Row>
            <Button size={SIZE} disabled={busy} onPress={() => answer({ action: 'yes' }, t('Ja gesendet'))}><Text>{t('Ja')}</Text></Button>
            <Button size={SIZE} variant="outline" disabled={busy} onPress={() => answer({ action: 'no' }, t('Nein gesendet'))}><Text>{t('Nein')}</Text></Button>
            <Button size={SIZE} variant="ghost" disabled={busy} onPress={() => setAsking(true)}><Text>{t('Rückfrage@@box')}</Text></Button>
          </Row>
        )}
      </Block>
    )
  }
  // A changed answer is not what the sentence to release was made from.
  const fact = suggestion && said === suggestion.text.trim() ? suggestion.fact : null
  return (
    <Block title={suggestion ? (editing ? t('Deine Antwort@@box') : t('Ace schlägt diese Antwort vor')) : t('Ace hat dazu nichts Freigegebenes gefunden')}>
      {editing
        ? <Reply label={t('Deine Antwort@@box')} text={text} onText={setText} autoFocus={!!suggestion} />
        : <Text selectable className={cn('rounded-md bg-background px-3 py-2', BODY)} testID="box-suggestion">{text}</Text>}
      <Private>{t('Niemand sonst sieht das, bis du es sendest.')}</Private>
      {!!fact && (
        <View className="gap-1">
          <View className="flex-row items-center gap-2">
            <Switch value={release} onValueChange={setRelease} accessibilityLabel={releases.option} testID="box-release" />
            <Pressable onPress={() => setRelease(!release)} focusable={false} className={cn('min-w-0 flex-1 justify-center', !D && 'min-h-11')}><Text className={D ? 'text-dense' : 'text-sm'}>{releases.option}</Text></Pressable>
          </View>
          {release && <Text className="pl-10 text-xs text-muted-foreground" testID="box-fact">{fact}</Text>}
        </View>
      )}
      <Row>
        <Button size={SIZE} disabled={busy || !said} onPress={() => answer({ action: 'send', text: said, ...(release && fact ? { release: fact } : {}) }, release && fact ? releases.sent : t('An {name} gesendet', { name }))}><Text>{t('Senden')}</Text></Button>
        {!editing && <Button size={SIZE} variant="outline" disabled={busy} onPress={() => setEditing(true)}><Text>{t('Ändern@@box')}</Text></Button>}
        {decline}
      </Row>
    </Block>
  )
}
