// The conversation with Ace after the introduction: one question at a time, each with a widget, everything can wait.
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, TextInput, View } from 'react-native'
import { ArrowUp, Check, Clock, SkipForward } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { startTour } from '@/lib/tour'
import { cn } from '@/lib/utils'
import { anim, Dots, Orb, Say } from './kit'
import { boxName, finish, proto, setOpen, useProto, type ProtoState, type StepId } from './state'
import { chatSteps, firstTasks, openSteps, ROLE, ROLES, roleOf, STEP } from './steps'
import { result, setRole, WIDGET } from './widgets'

const hello = (s: ProtoState) => (s.user.name ? `, ${s.user.name}` : '')

/** What Ace says before a step; it follows from what came before. */
function line(id: StepId, s: ProtoState): string {
  const done = (x: StepId) => s.open[x] === 'done'
  const repo = s.data.code?.repos[0]
  switch (id) {
    case 'ai': return `Hi, I’m Ace. This is **${boxName()}**, your own Agentbox. I live here and work for you, also when your devices are off.\n\nI think with Claude. Sign in with your Claude account and I can start.`
    case 'you': return `${done('ai') ? 'Thank you, now I can think.' : 'All right, I put that on your board. We can go on anyway.'} Tell me a little about you, then I only show you what fits.`
    case 'code': return `Nice to meet you${hello(s)}. Where is your code? I bring your projects here and take care of the keys.`
    case 'apps': return `Nice to meet you${hello(s)}. ${ROLE[roleOf(s)].asks}`
    case 'skills': return done('code') && repo ? `Your projects are here. I had a look at **${repo}** and picked the skills that fit it.` : `These skills fit what you do${s.role ? ` in ${ROLES.find((r) => r.id === s.role)!.label.toLowerCase()}` : ''}. I pick the right one by myself when I need it.`
    case 'routines': return 'Some things I can do without being asked. You find the result in your inbox when you start your day.'
    case 'phone': return 'Last one. Take me with you: the app on your phone shows the same board, and I can ask you when I need something.'
    default: return STEP[id].why
  }
}

function answer(text: string): string {
  if (/cost|price|pay|expens/i.test(text)) return 'Your Agentbox is €29 per month after the trial. Claude bills its own plan. What I use of it you see in Settings under Usage.'
  if (/safe|secure|privacy|data|password|see my/i.test(text)) return 'Everything you connect stays on this Agentbox. The people behind Agentbox cannot see your keys, files or chats.'
  if (/what can|who are|how do you|help/i.test(text)) return 'I take tasks from you, split them up if they are big, and bring you the result. Everything I do shows up as a card on your board.'
  return 'Good question. In the real Agentbox I answer it right here. In this prototype I only know a few answers, so let us go on with the step above.'
}

type Extra = { step: number; user: string; ace?: string }

function Ace({ children, first = true }: { children: React.ReactNode; first?: boolean }) {
  return (
    <View className="flex-row gap-3">
      <View className="w-7 pt-0.5">{first && <Orb size={28} />}</View>
      <View className="min-w-0 flex-1 gap-3">{children}</View>
    </View>
  )
}
const Mine = ({ text }: { text: string }) => (
  <View className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-secondary px-4 py-2.5" {...anim('rise')}><Text className="text-touch">{text}</Text></View>
)

function Done({ id, s, onChange }: { id: StepId; s: ProtoState; onChange: () => void }) {
  const ok = s.open[id] === 'done'
  return (
    <View className="min-h-12 flex-row items-center gap-2.5 rounded-xl border border-border bg-card py-1 pl-3 pr-1" testID={`chat-done-${id}`}>
      <Icon as={ok ? Check : Clock} size={16} tone={ok ? 'success' : 'muted-foreground'} />
      <Text className={cn('flex-1 text-sm', !ok && 'text-muted-foreground')}>{ok ? result(id, s.data, roleOf(s), s.user.name) : `${STEP[id].short} waits on your board`}</Text>
      <Button size="sm" variant="ghost" onPress={onChange} accessibilityLabel={`${ok ? 'Change' : 'Do now'}: ${STEP[id].short}`}><Text className="text-primary">{ok ? 'Change' : 'Do it now'}</Text></Button>
    </View>
  )
}

function Step({ id, i, live, s, extras, onNext }: { id: StepId; i: number; live: boolean; s: ProtoState; extras: Extra[]; onNext: () => void }) {
  const [text] = useState(() => line(id, s))
  const [phase, setPhase] = useState<'think' | 'talk' | 'ask'>(live ? 'think' : 'ask')
  const [again, setAgain] = useState(false)
  useEffect(() => { if (phase === 'think') { const t = setTimeout(() => setPhase('talk'), i ? 700 : 1100); return () => clearTimeout(t) } }, [])
  const Widget = WIDGET[id]
  return (
    <>
      <Ace>
        {phase === 'think' ? <Dots /> : <Say text={text} live={phase === 'talk'} onDone={() => setPhase('ask')} />}
        {phase === 'ask' && (live || again
          ? (
            <View className="rounded-2xl border border-border bg-card p-4" {...anim('rise')} testID={`chat-step-${id}`}>
              {id === 'skills' && <Text className="mb-3 self-start rounded-md bg-primary/20 px-2 py-1 text-xs">Suggestion: Ace reads your project first and explains his choice</Text>}
              <Widget onDone={() => { setAgain(false); if (live) onNext() }} later={() => { if (again) setAgain(false); else { setOpen(id, 'later'); onNext() } }} />
            </View>
          )
          : <Done id={id} s={s} onChange={() => setAgain(true)} />)}
      </Ace>
      {extras.map((e, k) => <View key={k} className="gap-5"><Mine text={e.user} />{e.ace !== undefined && <Ace>{e.ace ? <Say text={e.ace} live /> : <Dots />}</Ace>}</View>)}
    </>
  )
}

/** To the board: what was not done waits there as cards. */
export function toBoard(first?: { title: string; prompt: string }) {
  proto!.set((s) => ({
    stage: 'app', settings: null, role: s.role ?? 'personal',
    first: first ? { ...first, at: Date.now() } : null,
    boxes: s.boxes.map((b) => (b.id === s.box ? { ...b, setup: true } : b)),
  }))
  startTour()
}

function Finish({ s }: { s: ProtoState }) {
  const [said, setSaid] = useState(false)
  const role = roleOf(s)
  const steps = chatSteps(s.role)
  const open = openSteps(s)
  return (
    <Ace>
      <Say live text={`That’s it${hello(s)}. ${boxName()} is set up${open.length ? '. What is still open waits as cards on your board, you find it there under New' : ''}.`} onDone={() => setSaid(true)} />
      {said && (
        <>
          <View className="overflow-hidden rounded-2xl border border-border bg-card" {...anim('rise')} testID="chat-summary">
            {steps.map((id, i) => {
              const ok = s.open[id] === 'done'
              return (
                <View key={id} className={cn('flex-row items-center gap-3 px-4 py-3', i > 0 && 'border-t border-border')}>
                  <Icon as={STEP[id].icon} size={17} tone={ok ? 'foreground' : 'muted-foreground'} />
                  <View className="flex-1"><Text className={cn('text-sm font-medium', !ok && 'text-muted-foreground')}>{STEP[id].short}</Text><Text className="text-xs text-muted-foreground">{ok ? result(id, s.data, role, s.user.name) : 'Waits on your board'}</Text></View>
                  <View {...anim('check', 200 + i * 90)}><Icon as={ok ? Check : Clock} size={16} tone={ok ? 'success' : 'muted-foreground'} /></View>
                </View>
              )
            })}
          </View>
          <Text className="text-touch leading-relaxed">What should I start with? Pick one, or write your own below.</Text>
          <View className="gap-2.5" {...anim('rise', 150)}>
            {firstTasks(s).map((f) => (
              <Pressable key={f.title} accessibilityRole="button" onPress={() => toBoard(f)} className="min-h-16 flex-row items-center gap-3 rounded-xl border border-primary/50 bg-primary/10 px-4 py-3 active:bg-primary/20">
                <View className="flex-1 gap-0.5"><Text className="text-touch font-medium">{f.title}</Text><Text className="text-xs text-muted-foreground">{f.note}</Text></View>
                <Text className="text-sm font-medium text-primary">Start</Text>
              </Pressable>
            ))}
            <Button variant="ghost" size="sm" className="self-start" onPress={() => toBoard()}><Text className="text-muted-foreground">Just show me the board</Text></Button>
          </View>
        </>
      )}
    </Ace>
  )
}

export function Chat() {
  const s = useProto((x) => x)
  const steps = chatSteps(s.role)
  const at = Math.min(s.chatAt, steps.length)
  const [from] = useState(at)
  const [extras, setExtras] = useState<Extra[]>([])
  const [text, setText] = useState('')
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const next = () => proto!.set((x) => ({ chatAt: x.chatAt + 1 }))
  const later = () => { if (at < steps.length) { setOpen(steps[at], 'later'); next() } }

  const send = () => {
    const user = text.trim()
    if (!user) return
    setText('')
    const id = steps[at]
    if (!id) { toBoard({ title: user.slice(0, 60), prompt: user }); return }
    const reply = (ace: string, then?: () => void) => {
      const e: Extra = { step: at, user, ace: '' }
      setExtras((x) => [...x, e])
      setTimeout(() => { setExtras((x) => x.map((y) => (y === e ? { ...e, ace } : y))); if (then) setTimeout(then, 900) }, 900)
    }
    if (/^(later|skip|not now|no,? thanks?|next)\b/i.test(user)) { reply('Sure, that waits on your board.', later); return }
    const role = id === 'you' ? ROLES.find((r) => r.words.test(user))?.id : undefined
    if (role) {
      const name = user.match(/(?:i['’]?m|i am|my name is|call me)\s+([A-Z][\p{L}-]+)/u)?.[1]
      if (name) proto!.set((x) => ({ user: { ...x.user, name } }))
      reply('Got it.', () => { setRole(role, user); finish('you', { text: user }); next() })
      return
    }
    if (/^(yes|ok|okay|sure|sounds good|do it|go)\b/i.test(user) && (id === 'skills' || id === 'routines')) {
      const r = ROLE[roleOf(s)]
      reply('Done.', () => {
        if (id === 'skills') finish('skills', { ids: r.skills.map((k) => k.id) })
        else finish('routines', { ids: r.routines.map((k) => k.id), times: Object.fromEntries(r.routines.map((k) => [k.id, k.time])) })
        next()
      })
      return
    }
    reply(answer(user))
  }

  return (
    <View className="absolute inset-0 bg-background" {...anim('fade')} testID="proto-chat">
      <View className="h-14 flex-row items-center gap-3 border-b border-border pl-4 pr-2">
        <Orb size={26} />
        <Text className="text-title font-semibold">Ace</Text>
        <View className="ml-1 flex-row items-center gap-1" accessibilityLabel={`Step ${Math.min(at + 1, steps.length)} of ${steps.length}`}>
          {steps.map((id, i) => <View key={id} className={cn('h-1.5 rounded-full web:transition-all', i < at ? 'w-1.5 bg-success' : i === at ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/40')} />)}
        </View>
        <View className="flex-1" />
        <Button size="sm" variant="ghost" onPress={() => toBoard()} testID="chat-skip"><Text className="text-muted-foreground">Skip to the board</Text><Icon as={SkipForward} size={15} tone="muted-foreground" /></Button>
      </View>
      <ScrollView ref={scroll} className="flex-1" contentContainerClassName="mx-auto w-full max-w-content gap-6 px-5 pb-10 pt-8" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled">
        {steps.slice(0, at + 1).map((id, i) => <Step key={id} id={id} i={i} live={i === at} s={s} extras={extras.filter((e) => e.step === i)} onNext={next} />)}
        {at >= steps.length && <Finish s={s} key={from} />}
      </ScrollView>
      <View className="mx-auto w-full max-w-content px-4 pb-4 pt-2">
        <View className="min-h-[50px] flex-row items-center gap-2 rounded-[25px] border border-input bg-card pl-5 pr-1.5" {...({ dataSet: { hkBox: '' } } as object)}>
          <TextInput value={text} onChangeText={setText} onSubmitEditing={send} placeholder={at >= steps.length ? 'What should Ace do?' : 'Write to Ace …'} accessibilityLabel="Message to Ace" className="flex-1 py-3 text-base text-foreground web:font-sans" placeholderTextColor="hsl(var(--muted-foreground))" testID="chat-input" />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send} className={cn('h-10 w-10 items-center justify-center rounded-full bg-primary', !text.trim() && 'opacity-40')}><Icon as={ArrowUp} size={19} tone="primary-foreground" /></Pressable>
        </View>
      </View>
    </View>
  )
}
