// The setup as a talk with Ace (Doop: chat C1 to C10): one question at a time, each with a widget (components/setup).
// Everything can wait: what is left out becomes a card on the board. The order is fixed and needs no AI; free text goes
// to Ace once he has one. The box keeps the place, so a reload and another device go on at the same step. Nothing here
// waits for the box: Ace's first answer, repositories and skills arrive while the owner goes on.
//   ?intro=seen       the introduction ran already (Agentbox Cloud plays it while the box is built)
//   ?autonomy=normal  what the owner chose there (`off`: without Ace); whoever chose nothing is asked here
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react'
import { Platform, Pressable, ScrollView, TextInput, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useColorScheme } from 'nativewind'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowUp, ShieldCheck, SkipForward } from 'lucide-react-native'
import { AceSphere } from '@/components/ace/AceSphere'
import { AceWaiting } from '@/components/ace/AceWaiting'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { AceSays, Announce, BehindIcon, DoneRow, Mine, Say, type Behind } from '@/components/setup/ChatParts'
import { Problem, RISE } from '@/components/setup/kit'
import { partOf } from '@/components/setup/parts'
import { autonomyName, chosenOf, saveAutonomy, StepAutonomy, type Chosen } from '@/components/setup/StepAutonomy'
import { placeOf, saveYou } from '@/components/setup/StepYou'
import { useGuide, type Reply } from '@/components/setup/use-guide'
import { isBase, useSuggestion } from '@/components/setup/use-suggestion'
import { SETUP_WIDGETS } from '@/components/setup/widgets'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { aiCheck, useAiCheck } from '@/lib/ai-check'
import { boxPost, errorText, useBox, type SetupId, type SkillsTable, type ToolkitState, type Workflow } from '@/lib/box-api'
import { loadBoxName } from '@/lib/box-cloud'
import { arrived, cloning, useClone } from '@/lib/clone-run'
import { loadSetup, saveSetup, useSetup, type Setup } from '@/lib/box-setup'
import { haptic } from '@/lib/haptics'
import { lang, t } from '@/lib/i18n'
import { finishOnboarding } from '@/lib/onboarding'
import { some, stepLine, stepName, stepResult, type BoxFacts, type ChatStep } from '@/lib/setup-lines'
import { chatSteps, passed, roleIn } from '@/lib/setup-roles'
import { planText } from '@/lib/schedule'
import { stepRun, useStepRun } from '@/lib/step-run'
import { loadBotSettings, loadPlaces, setTab, toast, useStore } from '@/lib/store'
import { THEME } from '@/lib/theme'
import { startTour } from '@/lib/tour'
import { useDark } from '@/lib/use-dark'
import { cn } from '@/lib/utils'

const LATER = /^(später|nicht jetzt|überspringen|weiter|nein,? danke|later|skip|not now|next|no,? thanks?)\b/i
const YES = /^(ja|ok|okay|klar|gerne|mach das|yes|sure|sounds good|do it)\b[.! ]*$/i
const CHOICES: Record<string, () => string> = { once: () => t('Einmal erlauben'), session: () => t('Für diese Session'), always: () => t('Immer erlauben'), deny: () => t('Ablehnen') }

export default function SetupScreen() {
  useDark()
  const { intro, autonomy } = useLocalSearchParams<{ intro?: string; autonomy?: string }>()
  const auth = useStore((s) => s.auth)
  const setup = useSetup()
  const [checked, setChecked] = useState(false)
  const [box, setBox] = useState<BoxFacts>({ name: null, needsKey: false })
  // Undefined: not chosen yet; null: this box has no such settings.
  const [chosen, setChosen] = useState<Chosen | null>()
  useEffect(() => {
    if (auth === 'unpaired' || auth === 'refused') { router.replace('/signin'); return }
    if (auth !== 'ok') return
    let gone = false
    ;(async () => {
      const [found, name] = await Promise.all([loadSetup(), loadBoxName()])
      if (gone) return
      // Not a box, or one from before this chat.
      if (!found?.onboarding) { router.replace('/'); return }
      if (intro !== 'seen' && !found.onboarding.introSeen) { router.replace('/onboarding?next=setup'); return }
      finishOnboarding()
      if (!found.onboarding.introSeen || !found.onboarding.language) await saveSetup({ introSeen: true, ...placeOf(found.onboarding) }).catch(() => {})
      // Fills in what a template of Agentbox Cloud brought along.
      if (!found.onboarding.finishedAt) { await boxPost('guide/start').catch(() => {}); await loadSetup() }
      const level = await autonomyFrom(chosenOf(autonomy))
      if (!gone) { setChosen(level); setBox({ name, needsKey: found.aceNeedsKey }); setChecked(true) }
    })()
    return () => { gone = true }
  }, [auth])
  return (
    <View className="flex-1 bg-background" testID="setup">
      {checked && setup?.onboarding ? <Chat setup={setup} box={box} chosen={chosen} /> : <AceWaiting label={t('Ace kommt gleich …')} now />}
    </View>
  )
}

/** What Ace may do alone: the answer from the introduction, which counts at once, else what the box has saved. */
async function autonomyFrom(answer?: Chosen): Promise<Chosen | undefined | null> {
  const bot = await loadBotSettings().then((v) => v.settings.systemBot, () => null)
  if (!bot) return null
  if (!answer) return bot.enabled ? bot.autonomy : undefined
  try { await saveAutonomy(answer) } catch { return undefined }
  // The address must not save it again after a change here. Without Ace it stays: the box cannot tell that from a new one.
  if (answer !== 'off') router.setParams({ autonomy: undefined })
  return answer
}

/** Something the owner wrote: answered by Ace on the box (`sent`), or right here (`ace`). */
type Extra = { key: number; step: number; user: string; ace?: string; sent?: string }

function Chat({ setup, box, chosen }: { setup: Setup; box: BoxFacts; chosen: Chosen | undefined | null }) {
  const insets = useSafeAreaInsets()
  const { colorScheme } = useColorScheme()
  const [autonomy, setAutonomy] = useState<Level>(chosen ?? null)
  const o = setup.onboarding!
  const stepsOf = (from: Setup): ChatStep[] => chatSteps(from.onboarding).flatMap((id) => (id === 'you' && chosen !== null ? [id, 'autonomy'] : [id]))
  const steps = stepsOf(setup)
  const behind = (id: ChatStep, s = setup) => (id === 'autonomy' ? !!autonomy : passed(id, s.areas, s.onboarding))
  const [at, setAt] = useState(() => { const i = steps.findIndex((id) => !behind(id)); return i < 0 ? steps.length : i })
  const [extras, setExtras] = useState<Extra[]>([])
  const [text, setText] = useState('')
  const [said, setSaid] = useState('')
  const [leaving, setLeaving] = useState(false)
  const guide = useGuide()
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const current = steps[at] as ChatStep | undefined
  const hasAi = !!setup.areas.find((a) => a.id === 'ai')?.done

  /** On to the next step that is not behind yet. */
  const next = async () => {
    const now = (await loadSetup()) ?? setup
    const list = stepsOf(now)
    const i = list.findIndex((id, n) => n > at && !behind(id, now))
    setAt(i < 0 ? list.length : i)
  }
  const later = async () => {
    if (!current) return
    if (current === 'autonomy') endAutonomy('later')
    else try { await saveSetup({ later: [current] }) } catch (e) { toast(errorText(e), 'error'); return }
    next()
  }
  /** The address must not ask again after a reload. */
  const endAutonomy = (level: Level) => { setAutonomy(level); router.setParams({ autonomy: undefined }) }

  /** To the board: the box makes cards of what is open, the tour shows around. */
  const toBoard = async () => {
    setLeaving(true)
    try { await boxPost('onboarding/complete'); await Promise.all([loadSetup(), loadPlaces()]) } catch (e) { toast(errorText(e), 'error'); setLeaving(false); return }
    setTab('board')
    router.replace('/')
    startTour()
  }

  const send = async (user = text.trim()) => {
    if (!user) return
    if (user === text.trim()) setText('')
    const key = Date.now()
    const answer = (patch: Partial<Extra>) => { setExtras((all) => all.map((x) => (x.key === key ? { ...x, ...patch } : x))); if (patch.ace) setSaid(patch.ace) }
    setExtras((all) => [...all, { key, step: at, user }])
    if (current && LATER.test(user)) { answer({ ace: t('Klar, das wartet auf deinem Board.') }); later(); return }
    if (current && YES.test(user)) { answer({ ace: t('Dann nutz oben den Knopf, und ich lege los.') }); return }
    const role = current === 'you' && !user.includes('?') ? roleIn(user) : undefined
    try {
      if (role) {
        const name = user.match(/(?:ich bin|ich heiße|mein name ist|i['’]?m|i am|my name is|call me)\s+(\p{Lu}[\p{L}-]+)/iu)?.[1]
        await saveYou({ name: name && /^\p{Lu}/u.test(name) ? name : undefined, role, about: user }, o)
        answer({ ace: t('Verstanden.') })
        next()
      } else if (!hasAi && (aiCheck() ? await aiCheck() : true)) answer({ ace: current === 'ai' && box.needsKey ? t('Antworten kann ich erst, wenn eine KI verbunden ist. Füge oben einen API Schlüssel ein.') : current === 'ai' ? t('Antworten kann ich erst, wenn eine KI verbunden ist. Melde dich oben mit Claude an, oder nimm einen API Schlüssel.') : t('Antworten kann ich erst, wenn eine KI verbunden ist. Das holst du oben mit „Jetzt machen“ nach. Die Schritte hier gehen auch ohne.') })
      else answer({ sent: await guide.send(user) })
    } catch (e) {
      answer({ ace: errorText(e) })
      setText((now) => now || user)
    }
  }
  const down = () => scroll.current?.scrollToEnd({ animated: true })
  // Whoever scrolled up to read is not pulled down by the next message. Only the owner scrolls up, `down` never does.
  const follows = useRef(true)
  const lastY = useRef(0)
  const onScroll = ({ nativeEvent: { contentOffset: { y }, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (contentSize.height - layoutMeasurement.height - y < 40) follows.current = true
    else if (y < lastY.current) follows.current = false
    lastY.current = y
  }
  useEffect(() => { follows.current = true; down() }, [at, extras.length])
  const latest = extras.at(-1)?.sent
  const heard = latest && !guide.waits(latest) ? guide.repliesTo(latest).map((r) => ('text' in r ? r.text : r.command)).join('\n') : ''

  return (
    <KeyboardAvoider style={{ flex: 1 }} restInset={insets.bottom} onShow={down}>
      <View className="border-b border-border" style={{ paddingTop: insets.top }}>
        <View className="h-14 flex-row items-center gap-3 pl-4 pr-2">
          <AceSphere size={26} />
          <Text className="text-title font-semibold" role="heading" aria-level={1}>Ace</Text>
          <View className="ml-1 flex-row items-center gap-1" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={at} accessibilityLabel={t('Schritt {n} von {all}', { n: Math.min(at + 1, steps.length), all: steps.length })} testID="chat-dots">
            {steps.map((id, i) => <View key={id} className={cn('h-1.5 rounded-full web:transition-all', i < at ? 'w-1.5 bg-success' : i === at ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/40')} />)}
          </View>
          <View className="flex-1" />
          {!!current && <Button size="sm" variant="ghost" disabled={leaving} onPress={toBoard} testID="chat-skip"><Text className="text-muted-foreground">{t('Zum Board springen')}</Text><Icon as={SkipForward} size={15} tone="muted-foreground" /></Button>}
        </View>
      </View>
      <Announce text={heard || said} />
      {!current ? <Finish steps={steps} setup={setup} box={box.name} autonomy={autonomy} leaving={leaving} onSaid={setSaid} onBoard={toBoard} /> : <>
      <ScrollView ref={scroll} className="flex-1" contentContainerClassName="mx-auto w-full max-w-content gap-6 px-4 pb-10 pt-8" onContentSizeChange={() => { if (follows.current) down() }} onScroll={onScroll} scrollEventThrottle={32} keyboardShouldPersistTaps="handled">
        {steps.slice(0, at + 1).map((id, i) => (
          <View key={id} className="gap-6">
            <Step id={id} live={i === at} first={i === 0} greeted={steps[i - 1] === 'autonomy'} setup={setup} box={box} onSaid={setSaid} onNext={next} onLater={later}
              autonomy={id === 'autonomy' ? { now: autonomy, end: endAutonomy } : undefined} />
            {extras.filter((x) => x.step === i).map((x) => <Talk key={x.key} extra={x} guide={guide} onAnswer={send} />)}
          </View>
        ))}
      </ScrollView>
      <View className="mx-auto w-full max-w-content px-4 pb-4 pt-2">
        <View className="min-h-[50px] flex-row items-center gap-2 rounded-[25px] border border-input bg-card pl-5 pr-1.5" {...({ dataSet: { hkBox: '' } } as object)}>
          <TextInput ref={input} value={text} onChangeText={setText} onSubmitEditing={() => send()} submitBehavior="submit" blurOnSubmit={false} placeholder={t('Schreib Ace …')} accessibilityLabel={t('Nachricht an Ace')} className="flex-1 py-3 text-base text-foreground web:font-sans" placeholderTextColor={THEME[colorScheme === 'dark' ? 'dark' : 'light']['muted-foreground']} testID="chat-input" />
          <Pressable accessibilityRole="button" accessibilityLabel={t('Senden')} disabled={!text.trim()} onPress={() => { haptic('select'); send(); if (Platform.OS === 'web') input.current?.focus() }} className={cn('h-10 w-10 items-center justify-center rounded-full bg-primary', !text.trim() && 'opacity-40')} testID="chat-send"><Icon as={ArrowUp} size={19} tone="primary-foreground" /></Pressable>
        </View>
      </View>
      </>}
    </KeyboardAvoider>
  )
}

/** On the web the keyboard goes on in what just appeared, unless the owner is writing. */
function useFocusOn(box: RefObject<ComponentRef<typeof View> | null>, open: boolean) {
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return
    const field = document.activeElement
    if (field instanceof HTMLInputElement && field.value) return
    ;(box.current as unknown as HTMLElement | null)?.focus({ preventScroll: true })
  }, [open])
}

type Level = Chosen | 'later' | null
type StepInfo = { id: ChatStep; setup: Setup; box: BoxFacts; live: boolean; first: boolean; greeted: boolean; onSaid: (text: string) => void; onNext: () => void; onLater: () => void; autonomy?: { now: Level; end: (level: Level) => void } }

function Step({ id, setup, box: facts, live, first, greeted, onSaid, onNext, onLater, autonomy }: StepInfo) {
  const [text] = useState(() => stepLine(id, setup, { ...facts, aiSoon: !!aiCheck(), chosen: !!autonomy?.now, cloning: !!cloning().length }, greeted))
  const [phase, setPhase] = useState<'think' | 'talk' | 'ask'>(live ? 'think' : 'ask')
  const [again, setAgain] = useState(false)
  const box = useRef<ComponentRef<typeof View>>(null)
  useEffect(() => {
    if (!live) return
    const timer = setTimeout(() => { setPhase('talk'); onSaid(text) }, first ? 1000 : 600)
    return () => clearTimeout(timer)
  }, [])
  const open = phase === 'ask' && (live || again)
  useFocusOn(box, open)
  const Widget = id === 'autonomy' ? null : SETUP_WIDGETS[id]
  const done = () => { setAgain(false); if (live) onNext(); else loadSetup() }
  // The skills come as messages of their own; to change them later there is one card like everywhere.
  const messages = id === 'toolkit' && !again
  const widget = open && (
    <View ref={box} tabIndex={-1} role="group" accessibilityLabel={stepName(id)} className={cn(!messages && 'rounded-2xl border border-border bg-card p-4', RISE)} testID={`chat-step-${id}`}>
      {Widget ? <Widget inChat={id !== 'toolkit' || messages} onDone={done} onLater={again ? () => setAgain(false) : onLater} />
        : autonomy && <StepAutonomy level={levelOf(autonomy.now) ?? 'normal'} onDone={(level) => { autonomy.end(level); done() }} onLater={again ? () => setAgain(false) : onLater} />}
    </View>
  )
  return (
    <>
      <AceSays waiting={phase === 'think'}>
        {phase !== 'think' && <Say text={text} live={phase === 'talk'} onDone={() => setPhase('ask')} />}
        {!messages && widget}
        {phase === 'ask' && !open && <StepBehind id={id} setup={setup} autonomy={autonomy?.now ?? null} onChange={() => setAgain(true)} />}
      </AceSays>
      {messages && widget}
    </>
  )
}

const levelOf = (level: Level) => (level === 'off' || level === 'later' ? null : level)
function autonomyState(chosen: Level): Behind {
  const level = levelOf(chosen)
  if (level) return { ok: true, text: t('Was Ace allein darf: {level}', { level: autonomyName(level) }), short: autonomyName(level) }
  return chosen === 'off' ? { ok: true, text: t('Ace macht nichts von selbst'), short: t('Nichts') } : { ok: false, text: t('Du kannst das in den Einstellungen ändern') }
}

function StepBehind({ id, setup, autonomy, onChange }: { id: ChatStep; setup: Setup; autonomy: Level; onChange: () => void }) {
  const state = useBehind(id, setup, autonomy)
  // What still runs would change under the owner's hands.
  const running = useStepRun(id as SetupId)?.busy
  return <DoneRow id={id} name={stepName(id)} state={state} onChange={running ? undefined : onChange} />
}
/** What is still on its way (repositories, skills, routines) is neither done nor waiting. A sign in counts at once, Ace's
 * first answer is only heard of when it fails. */
function useBehind(id: ChatStep, setup: Setup, autonomy: Level): Behind {
  const [installing, setInstalling] = useState(false)
  const { data, reload: reloadToolkit } = useBox<ToolkitState>(id === 'toolkit' ? 'toolkit/get' : null, undefined, installing ? 2000 : undefined)
  const catalog = useSuggestion(id === 'toolkit').data?.items
  const { data: table, reload: reloadTable } = useBox<SkillsTable>(id === 'toolkit' ? 'skills/table' : null)
  const ai = useAiCheck()
  const clone = useClone()
  const work = useStepRun(id as SetupId)
  const { data: routines, reload } = useBox<Workflow[]>(id === 'routines' ? 'workflows/list' : null)
  useEffect(() => { reload(); reloadTable(); reloadToolkit() }, [setup, work?.busy])
  const run = data?.run
  useEffect(() => { setInstalling(!!run); if (data && !run) loadSetup() }, [!!data, !!run])
  if (id === 'autonomy') return autonomyState(autonomy)
  if (id === 'ai' && ai.busy) return { ok: true, text: ai.key ? t('API Schlüssel ist verbunden') : t('Mit Claude angemeldet') }
  if (id === 'ai' && ai.problem && !setup.onboarding?.completed.includes('ai')) return { ok: false, failed: true, text: ai.problem }
  if (work?.problem) return { ok: false, failed: true, retry: work.retry, text: id === 'routines' ? t('Nicht alle Routinen ließen sich starten. {problem}', { problem: work.problem }) : t('Die Skills ließen sich nicht einrichten. {problem}', { problem: work.problem }) }
  if (work?.busy) return { ok: false, busy: true, text: id === 'toolkit' ? t('Skills werden eingerichtet …') : work.total > 1 ? t('Routinen werden gestartet, {done} von {total}', { done: work.done, total: work.total }) : t('Routinen werden gestartet …') }
  if (id === 'repos' && clone?.running) return { ok: false, busy: true, text: t('Projekte kommen an, {done} von {total} fertig', { done: arrived(clone), total: clone.repos.length }) }
  const missing = id === 'repos' ? clone?.repos.filter((r) => r.state === 'failed') : undefined
  if (missing?.length) return { ok: false, text: t('{names} ist nicht angekommen', { names: some(missing.map((r) => r.name)) }) }
  if (run) return { ok: false, busy: true, text: t('Fähigkeiten werden eingerichtet, {done} von {total}', { done: run.done, total: run.total }) }
  const failed = data?.issues.filter((i) => i.state === 'failed') ?? []
  if (failed.length) return { ok: false, text: t('{names} ließ sich nicht einrichten', { names: failed.map((i) => i.name).join(', ') }) }
  const result = stepResult(id, setup.areas.find((a) => a.id === id), setup)
  if (!result.ok) return result
  // What the owner picked, not what every box has.
  const picked = table ? table.targets.flatMap((x) => (x.saved ? x.selected : [])) : data?.selection.skills.filter((x) => data.installed.skills.includes(x))
  const skills = (table?.skills ?? catalog)?.filter((i) => !isBase(i) && picked?.includes(i.id)).map((i) => i.name)
  const started = routines?.filter((w) => w.active).map((w) => `${w.name}, ${planText(w, t, lang)}`)
  return { ...result, text: some(skills ?? started ?? []) || result.text }
}

function Talk({ extra, guide, onAnswer }: { extra: Extra; guide: ReturnType<typeof useGuide>; onAnswer: (text: string) => void }) {
  const { sent, ace } = extra
  const replies = sent ? guide.repliesTo(sent) : []
  const waits = sent ? guide.waits(sent) : !ace
  const run = (change: Promise<unknown>) => { change.catch((e) => toast(errorText(e), 'error')) }
  return (
    <>
      <Mine text={extra.user} />
      <AceSays waiting={waits}>
        {!!ace && <Say text={ace} live />}
        {replies.map((r) => <Answer key={r.id} reply={r} onAnswer={onAnswer} onApprove={(choice) => run(guide.approve(r.id, choice))} onRetry={() => run(guide.retry())} />)}
        {!!sent && !waits && !replies.length && <Say text={t('Lass uns mit dem Schritt oben weitermachen.')} live />}
      </AceSays>
    </>
  )
}

function Answer({ reply, onAnswer, onApprove, onRetry }: { reply: Reply; onAnswer: (text: string) => void; onApprove: (choice: string) => void; onRetry: () => void }) {
  if (reply.kind === 'error') return <Problem text={reply.text || t('Das hat nicht geklappt.')} action={t('Nochmal versuchen')} onPress={onRetry} />
  if (reply.kind === 'question') {
    return (
      <View className="gap-2">
        <Say text={reply.text} />
        {!reply.answer && <View className="flex-row flex-wrap gap-2">{reply.options.map((x) => <Button key={x} size="sm" variant="outline" onPress={() => onAnswer(x)}><Text>{x}</Text></Button>)}</View>}
      </View>
    )
  }
  if (reply.kind === 'approval') {
    return (
      <View className="gap-2 rounded-xl border border-border bg-card p-3">
        <Text className="text-sm">{t('Ace möchte das ausführen. Erlaubst du es?')}</Text>
        <Text className="rounded-md bg-muted px-2 py-1.5 font-mono text-xs" selectable>{reply.command}</Text>
        {!reply.answer && <View className="flex-row flex-wrap gap-2">{reply.choices.map((x) => <Button key={x} size="sm" variant="outline" onPress={() => onApprove(x)}><Text>{CHOICES[x]?.() ?? x}</Text></Button>)}</View>}
      </View>
    )
  }
  return <Say text={reply.text} live />
}

function SummaryRow({ id, setup, autonomy, first }: { id: ChatStep; setup: Setup; autonomy: Level; first: boolean }) {
  const state = useBehind(id, setup, autonomy)
  return (
    <View className={cn('flex-row items-center gap-3 px-4 py-3', !first && 'border-t border-border')} testID={`summary-${id}`}>
      <Icon as={id === 'autonomy' ? ShieldCheck : partOf(id).icon} size={18} tone={state.ok ? 'foreground' : 'muted-foreground'} />
      <View className="min-w-0 flex-1"><Text className={cn('text-sm font-medium', !state.ok && 'text-muted-foreground')}>{stepName(id)}</Text><Text className="text-xs text-muted-foreground" numberOfLines={2}>{state.short ?? state.text}</Text></View>
      <BehindIcon {...state} />
    </View>
  )
}

/** The last page: what is set up, and the one way on. On a phone the button stays at the bottom, only the list scrolls. */
function Finish({ steps, setup, box, autonomy, leaving, onSaid, onBoard }: { steps: ChatStep[]; setup: Setup; box: string | null; autonomy: Level; leaving: boolean; onSaid: (text: string) => void; onBoard: () => void }) {
  const o = setup.onboarding!
  const insets = useSafeAreaInsets()
  const phone = useWindowDimensions().width < 768
  const [text] = useState(() => {
    const onItsWay = (id: SetupId) => (id === 'ai' && !!aiCheck()) || (id === 'toolkit' && o.completed.includes(id)) || !!stepRun(id)?.busy
    const open = steps.some((id) => id !== 'autonomy' && !onItsWay(id) && !stepResult(id, setup.areas.find((a) => a.id === id), setup).ok)
    return [o.name ? t('Das war’s, {name}.', { name: o.name }) : t('Das war’s.'), box ? t('**{box}** ist eingerichtet.', { box }) : t('Deine Agentbox ist eingerichtet.'), ...(open ? [t('Was noch offen ist, wartet als Karte auf deinem Board, ganz vorne unter „New“.')] : [])].join(' ')
  })
  const [said, setSaid] = useState(false)
  const summary = useRef<ComponentRef<typeof View>>(null)
  useFocusOn(summary, said)
  useEffect(() => onSaid(text), [])
  return (
    <View className={cn('mx-auto w-full max-w-content flex-1 gap-6 px-4 pt-8', !phone && 'justify-center')} style={{ paddingBottom: insets.bottom + 24 }} testID="chat-end">
      <AceSays><Say text={text} live onDone={() => setSaid(true)} /></AceSays>
      {said && (
        <>
          <ScrollView style={{ flexGrow: phone ? 1 : 0, flexShrink: 1 }}>
            <View ref={summary} tabIndex={-1} role="group" accessibilityLabel={t('Zusammenfassung')} className={cn('overflow-hidden rounded-2xl border border-border bg-card', RISE)} testID="chat-summary">
              {steps.map((id, i) => <SummaryRow key={id} id={id} setup={setup} autonomy={autonomy} first={i === 0} />)}
            </View>
          </ScrollView>
          <Button className="h-[52px]" disabled={leaving} onPress={onBoard} testID="chat-board">{leaving && <Spinner tone="primary-foreground" />}<Text className="text-base">{t('Zu deiner Agentbox')}</Text></Button>
        </>
      )}
    </View>
  )
}
