// The first-start onboarding (Doop: feature/agentbox-ui-onboarding, design-changes/agentbox-ui-onboarding.md):
// eleven steps on a dark stage, once per device after its first connection (lib/onboarding.ts), again from
// Settings → About. Phone: the picture above the text; desktop: text left, picture right. The choices are saved
// for real: Mat on or off and its autonomy, a first project with labels, plugins, notifications, a first task.
import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ArrowLeft, Bell, Blocks, Bot, CheckCircle2, Inbox, LayoutGrid, Lock, MessagesSquare, MonitorSmartphone, Puzzle, ShieldCheck, Smartphone, Sparkles } from 'lucide-react-native'
import type { HermesSettings, LabelColor } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Banner, Chip, Choice, Feature, Orb, Progress, Rise, useCycle } from '@/components/onboarding/parts'
import { createLabel, createProject, getState, loadBotSettings, saveBotSettings, setPrefs, toast, useStore } from '@/lib/store'
import { capabilityLabel, updatePlugin } from '@/lib/plugins'
import { setupNotifications } from '@/lib/notify'
import { automationPush, saveAutomationPush } from '@/lib/push-settings'
import { finishOnboarding } from '@/lib/onboarding'
import { setSharedDraft } from '@/lib/share'
import { layoutFor, showNewChat } from '@/lib/nav'
import { LABEL_DOT } from '@/lib/places'
import { isDesktop } from '@/lib/desktop'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type Autonomy = HermesSettings['systemBot']['autonomy']
const LABELS: { name: string; color: LabelColor }[] = [
  { name: 'Reisen', color: 'blue' }, { name: 'Haushalt', color: 'green' }, { name: 'Arbeit', color: 'violet' }, { name: 'Familie', color: 'pink' },
]
const TOUR = [
  { icon: LayoutGrid, label: 'Board', text: 'Alle Aufgaben als Karten: offen, läuft, wartet auf dich, fertig.' },
  { icon: MessagesSquare, label: 'Chat', text: 'Schnelle Fragen, ohne dass daraus eine Karte wird.' },
  { icon: Inbox, label: 'Inbox', text: 'Erinnerungen, Ergebnisse und Fragen an einer Stelle.' },
  { icon: Blocks, label: 'Skills & MCPs', text: 'Was dein Assistent kann und womit er arbeitet.' },
  { icon: Puzzle, label: 'Plugins', text: 'Zusätze wie Mail oder Kalender, jeweils als eigener Tab.' },
]
const FIRST_TASKS = ['Plan unser Wochenende in Lissabon', 'Erinnere mich jeden Freitag an den Wochenrückblick', 'Fasse meine Woche zusammen']

/** What the user picked so far; saved step by step when they go on. */
type Draft = {
  bot: HermesSettings['systemBot'] | null
  botOn: boolean
  autonomy: Autonomy
  readChats: boolean
  project: string
  labels: string[]
  plugins: string[]
  push: { automations: boolean; agents: boolean; systemBot: boolean }
  task: string
}

type Step = {
  id: string
  title: string
  text?: string
  visual: ReactNode
  body?: ReactNode
  next: string
  skip?: string
  /** Saves the step's choice; runs on "next" only. */
  save?: () => Promise<unknown>
  hidden?: boolean
}

export default function Onboarding() {
  const desktop = layoutFor(useWindowDimensions().width) === 'desktop'
  const plugins = useStore((s) => s.plugins)
  const hasPlaces = useStore((s) => !!s.places)
  const [d, setD] = useState<Draft>({
    bot: null, botOn: true, autonomy: 'normal', readChats: true, project: t('Zuhause'), labels: LABELS.map((l) => l.name), plugins: [],
    push: { automations: automationPush().automations !== false, agents: automationPush().agents !== false, systemBot: automationPush().systemBot !== false }, task: FIRST_TASKS[0],
  })
  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  useEffect(() => {
    loadBotSettings().then((v) => patch({ bot: v.settings.systemBot, botOn: true, autonomy: v.settings.systemBot.autonomy, readChats: v.settings.systemBot.events.turn })).catch(() => {})
  }, [])
  const name = d.bot?.name || 'Mat'
  const offered = plugins.filter((p) => !p.enabled && p.state !== 'error')
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  const steps: Step[] = [
    {
      id: 'welcome', title: t('Dein Assistent, der mitdenkt.'), next: t("Los geht's"),
      text: t('Agentbox erledigt Aufgaben für dich, behält den Überblick und meldet sich, wenn es dich braucht.'),
      visual: (
        <View className="items-center gap-3">
          <Orb label="A" />
          <View className="flex-row flex-wrap justify-center gap-2">
            {['Tisch für Samstag wartet', '3 Aufgaben laufen', 'Wochenrückblick fertig'].map((c, i) => <Rise key={c} index={i + 2}><Chip text={t(c)} dot={['bg-warning', 'bg-info', 'bg-success'][i]} /></Rise>)}
          </View>
        </View>
      ),
    },
    {
      id: 'connected', title: t('Verbunden mit deiner Agentbox'), next: t('Fortfahren'),
      text: t('Alles läuft auf deiner eigenen Box. Die Verbindung ist verschlüsselt, ohne Einrichtung.'),
      visual: <View className="h-24 w-24 items-center justify-center rounded-3xl border border-white/15 bg-white/10"><Icon as={ShieldCheck} size={44} color="#8b89ff" /></View>,
      body: (
        <View className="gap-4">
          <Feature icon={Lock} title={t('Ende zu Ende verschlüsselt')} />
          <Feature icon={ShieldCheck} title={t('Deine Daten bleiben bei dir')} />
          <Feature icon={MonitorSmartphone} title={t('Auf Handy und Rechner gleich')} />
        </View>
      ),
    },
    {
      id: 'how', title: t('So arbeitet Agentbox'), next: t('Fortfahren'),
      visual: (
        <View className="w-full max-w-sm gap-3">
          <View className="self-end rounded-2xl rounded-br-sm bg-primary px-4 py-2.5"><Text className="text-white">{t('Plan unser Wochenende in Lissabon')}</Text></View>
          <View className="gap-2 rounded-xl border border-white/10 bg-white/5 p-3">
            <Text className="text-xs font-medium uppercase text-white/50">{t('Läuft')}</Text>
            <Text className="font-medium text-white">{t('Wochenende Lissabon')}</Text>
            <View className="flex-row flex-wrap gap-2"><Chip text={t('Hotels vergleichen')} /><Chip text={t('Flug buchen?')} dot="bg-warning" /></View>
          </View>
        </View>
      ),
      body: (
        <View className="gap-4">
          <Feature icon={MessagesSquare} title={t('Du schreibst, was du brauchst')} text={t('Ganz normal, wie an einen Menschen.')} />
          <Feature icon={LayoutGrid} title={t('Daraus wird eine Karte auf dem Board')} text={t('Du siehst jederzeit, was gerade läuft.')} />
          <Feature icon={Bell} title={t('Du bekommst Bescheid')} text={t('Wenn etwas fertig ist oder eine Frage offen ist.')} />
        </View>
      ),
    },
    {
      id: 'mat', title: t('Das ist {name}', { name }), next: t('{name} einschalten', { name }), skip: t('Ohne {name} weiter', { name }), hidden: !d.bot,
      text: t('{name} behält dein Board im Blick, räumt auf und fragt nach, bevor etwas Wichtiges passiert.', { name }),
      visual: <Orb label={name.slice(0, 1)} size={84} />,
    },
    {
      id: 'autonomy', title: t('Wie selbstständig soll {name} sein?', { name }), next: t('Fortfahren'), hidden: !d.bot || !d.botOn,
      visual: <Orb label={name.slice(0, 1)} size={64} />,
      body: (
        <View className="gap-3">
          {([
            ['cautious', 'Vorsichtig', 'Fragt vor jeder Aktion.'],
            ['normal', 'Normal', 'Erledigt Kleinigkeiten selbst, fragt bei Wichtigem.'],
            ['full', 'Voll', 'Handelt selbst und sagt dir danach Bescheid.'],
          ] as const).map(([id, title, text]) => (
            <Choice key={id} testID={`onb-autonomy-${id}`} title={t(title)} description={t(text)} selected={d.autonomy === id} onPress={() => patch({ autonomy: id })} />
          ))}
          <View className="flex-row items-center gap-3 rounded-xl border border-white/10 p-4">
            <Text className="flex-1 text-white">{t('Darf fertige Chats lesen')}</Text>
            <Switch value={d.readChats} onValueChange={(v) => patch({ readChats: v })} accessibilityLabel={t('Darf fertige Chats lesen')} />
          </View>
        </View>
      ),
      save: () => saveBotSettings({ systemBot: { autonomy: d.autonomy, events: { ...d.bot!.events, turn: d.readChats } } }),
    },
    {
      id: 'tour', title: t('Dein Überblick'), next: t('Fortfahren'),
      text: t('Oben findest du alles, was dein Assistent für dich tut.'),
      visual: <Tour />,
    },
    {
      id: 'project', title: t('Ordnung von Anfang an'), next: t('Projekt anlegen'), skip: t('Überspringen'), hidden: !hasPlaces,
      text: t('Ein Projekt ist ein eigenes Board. Labels sortieren die Karten darin.'),
      visual: (
        <View className="w-full max-w-sm gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
          <Text className="font-semibold text-white">{d.project || t('Projekt')}</Text>
          <View className="flex-row flex-wrap gap-2">
            {LABELS.filter((l) => d.labels.includes(l.name)).map((l) => <Chip key={l.name} text={t(l.name)} dot={LABEL_DOT[l.color]} />)}
          </View>
        </View>
      ),
      body: (
        <View className="gap-4">
          <Input value={d.project} onChangeText={(v) => patch({ project: v })} placeholder={t('Name des Projekts')} testID="onb-project-name" />
          <View className="flex-row flex-wrap gap-2">
            {LABELS.map((l) => <Chip key={l.name} testID={`onb-label-${l.name}`} text={t(l.name)} dot={LABEL_DOT[l.color]} on={d.labels.includes(l.name)} onPress={() => patch({ labels: toggle(d.labels, l.name) })} />)}
          </View>
        </View>
      ),
      save: async () => {
        if (!d.project.trim()) return
        const r = await createProject(d.project.trim())
        const id = r.project?.id
        if (!id) return
        for (const l of LABELS.filter((x) => d.labels.includes(x.name))) await createLabel({ project: id, name: t(l.name), color: l.color, profile: null })
        await setPrefs({ project: id, labelFilter: [] })
      },
    },
    {
      id: 'tools', title: t('Was soll dein Assistent noch können?'), skip: d.plugins.length ? t('Ohne Zusätze weiter') : undefined,
      next: d.plugins.length ? t('{n} einschalten', { n: d.plugins.length }) : t('Fortfahren'),
      text: offered.length ? t('Zusätze bringen eigene Tabs und Fähigkeiten mit. Du kannst sie jederzeit in den Einstellungen ändern.') : t('Alle Zusätze sind schon eingeschaltet. Neue findest du unter Einstellungen → Plugins.'),
      visual: (
        <View className="flex-row flex-wrap justify-center gap-3">
          {(offered.length ? offered : plugins).slice(0, 6).map((p) => (
            <View key={p.id} className={cn('h-14 w-14 items-center justify-center rounded-2xl border web:transition-colors', d.plugins.includes(p.id) || p.enabled ? 'border-onb-glow bg-onb-glow/20' : 'border-white/10 bg-white/5')}>
              <Icon as={Puzzle} size={22} color="#fff" />
            </View>
          ))}
        </View>
      ),
      body: (
        <View className="gap-3">
          {offered.map((p) => (
            <Choice key={p.id} testID={`onb-plugin-${p.id}`} title={p.name} description={p.description} selected={d.plugins.includes(p.id)} onPress={() => patch({ plugins: toggle(d.plugins, p.id) })}>
              {d.plugins.includes(p.id) && p.capabilities.length > 0 && (
                <Text className="pt-1 text-xs text-white/50">{t('Darf: {list}', { list: p.capabilities.map((c) => capabilityLabel(c, p.oauth, p)).join(', ') })}</Text>
              )}
            </Choice>
          ))}
        </View>
      ),
      save: async () => {
        for (const id of d.plugins) {
          const p = getState().plugins.find((x) => x.id === id)
          if (p) await updatePlugin(id, { enabled: true, consent: p.capabilities, consentHosts: p.hosts })
        }
      },
    },
    {
      id: 'notifications', title: t('Nichts verpassen'), next: t('Mitteilungen erlauben'), skip: t('Später'),
      text: t('Agentbox meldet sich nur, wenn es wirklich etwas für dich gibt.'),
      visual: (
        <View className="w-full max-w-sm gap-2">
          {[['Tisch für Samstag', 'Reserviert für 19:30, vier Personen.'], ['Erinnerung', 'Herr Berger zurückrufen.'], ['Fertig: Wochenrückblick', 'Fünf Punkte für deine Woche.']].map(([a, b], i) => (
            <Rise key={a} index={i + 1}><Banner title={t(a)} text={t(b)} /></Rise>
          ))}
        </View>
      ),
      body: (
        <View className="gap-1">
          {([['automations', 'Erinnerungen und Ergebnisse'], ['agents', 'Fragen und Freigaben'], ['systemBot', 'Hinweise von {name}']] as const).map(([key, label]) => (
            <View key={key} className="flex-row items-center gap-3 py-2">
              <Text className="flex-1 text-white">{t(label, { name })}</Text>
              <Switch value={d.push[key]} onValueChange={(v) => patch({ push: { ...d.push, [key]: v } })} accessibilityLabel={t(label, { name })} testID={`onb-push-${key}`} />
            </View>
          ))}
        </View>
      ),
      save: async () => {
        await saveAutomationPush(d.push)
        await setupNotifications(true).catch(() => false)
      },
    },
    {
      id: 'devices', next: t('Fortfahren'),
      title: desktop || isDesktop ? t('Auch auf dem Handy') : t('Auch am Rechner'),
      text: desktop || isDesktop
        ? t('Öffne auf deiner Agentbox „Gerät koppeln“ oder starte {cmd}, und scanne den QR-Code mit der Agentbox-App.', { cmd: 'agentbox-ui pair' })
        : t('Mit der Desktop-App für Mac und Windows hast du dein Board auch am Rechner. Koppeln geht dort mit einem QR-Code.'),
      visual: (
        <View className="flex-row items-center gap-6">
          <View className="h-20 w-28 items-center justify-center rounded-xl border border-white/15 bg-white/5"><Icon as={MonitorSmartphone} size={30} color="#fff" /></View>
          <View className="h-px w-10 bg-onb-glow" />
          <View className="h-24 w-14 items-center justify-center rounded-2xl border border-white/15 bg-white/5"><Icon as={Smartphone} size={24} color="#fff" /></View>
        </View>
      ),
    },
    {
      id: 'ready', title: t('Startklar.'), next: t('Aufgabe starten'), skip: t('Zum Board'),
      text: t('Womit soll dein Assistent anfangen?'),
      visual: <View className="h-24 w-24 items-center justify-center rounded-full bg-success/20"><Icon as={CheckCircle2} size={48} color="#34d399" /></View>,
      body: (
        <View className="gap-3">
          {FIRST_TASKS.map((x) => <Choice key={x} icon={Sparkles} title={t(x)} selected={d.task === x} onPress={() => patch({ task: x })} />)}
        </View>
      ),
    },
  ]
  const shown = steps.filter((s) => !s.hidden)
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const step = shown[Math.min(at, shown.length - 1)]
  const last = step === shown[shown.length - 1]

  const finish = async (task?: string) => {
    await finishOnboarding()
    router.replace('/')
    if (task) { setSharedDraft({ text: t(task), imageUri: null }); showNewChat() }
  }
  const go = async (save: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      // Mat: "next" switches it on, "skip" off (and hides the autonomy step).
      if (step.id === 'mat') { patch({ botOn: save }); await saveBotSettings({ systemBot: { enabled: save } }) }
      else if (save && step.save) await step.save()
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error')
    } finally { setBusy(false) }
    haptic('select')
    if (last) finish(save ? d.task : undefined)
    else setAt((i) => i + 1)
  }

  const head = (
    <Rise key={`${step.id}-head`} className="gap-3">
      <Text className="font-semibold text-white" style={{ fontSize: desktop ? 40 : 28, lineHeight: desktop ? 46 : 34 }} accessibilityRole="header">{step.title}</Text>
      {!!step.text && <Text className="text-touch leading-6 text-white/70">{step.text}</Text>}
    </Rise>
  )
  const body = step.body ? <Rise key={`${step.id}-body`} index={2}>{step.body}</Rise> : null
  const actions = (
    <View className={cn('gap-2', desktop && 'flex-row items-center')}>
      <Pressable testID="onb-next" disabled={busy} onPress={() => go(true)} className={cn('h-12 items-center justify-center rounded-xl bg-primary px-6 active:opacity-80 web:hover:bg-primary/85', busy && 'opacity-60')}>
        <Text className="font-medium text-white">{step.next}</Text>
      </Pressable>
      {!!step.skip && (
        <Pressable testID="onb-skip" disabled={busy} onPress={() => go(false)} className="h-12 items-center justify-center rounded-xl px-6 web:hover:bg-white/10">
          <Text className="text-white/70">{step.skip}</Text>
        </Pressable>
      )}
    </View>
  )
  const top = (
    <View className="flex-row items-center gap-4">
      <Pressable onPress={() => setAt((i) => Math.max(0, i - 1))} disabled={at === 0} className={cn('h-9 w-9 items-center justify-center rounded-lg', at === 0 && 'opacity-0')} accessibilityLabel={t('Zurück')}>
        <Icon as={ArrowLeft} size={18} color="#fff" />
      </Pressable>
      <Progress step={at} count={shown.length} />
      <Pressable testID="onb-close" onPress={() => finish()} className="h-9 justify-center px-2"><Text className="text-sm text-white/60">{t('Überspringen')}</Text></Pressable>
    </View>
  )

  return (
    <SafeAreaView className="flex-1 bg-onb-stage" testID={`onboarding-${step.id}`}>
      <View className={cn('flex-1', desktop ? 'px-10 py-6' : 'px-5 py-3')}>
        {top}
        {desktop ? (
          <View className="flex-1 flex-row gap-12 pt-6">
            <ScrollView className="max-w-[520px] flex-1" contentContainerClassName="flex-grow justify-center gap-8 py-6">
              {head}
              {body}
              {actions}
            </ScrollView>
            <View className="flex-1 items-center justify-center rounded-3xl border border-white/10 bg-white/[0.03] p-10">
              <Rise key={`${step.id}-visual`} index={1}><View style={{ transform: [{ scale: 1.4 }] }}>{step.visual}</View></Rise>
            </View>
          </View>
        ) : (
          <>
            <ScrollView className="flex-1" contentContainerClassName="flex-grow justify-center gap-8 py-6" keyboardShouldPersistTaps="handled">
              <Rise key={`${step.id}-visual`} className="items-center">{step.visual}</Rise>
              {head}
              {body}
            </ScrollView>
            {actions}
          </>
        )}
      </View>
    </SafeAreaView>
  )
}

/** The header tabs, one after another highlighted with what each is for (tap one to stop the cycle). */
function Tour() {
  const [i, pick] = useCycle(TOUR.length)
  const tab = TOUR[i]
  return (
    <View className="w-full max-w-md gap-4">
      <View className="flex-row flex-wrap justify-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
        {TOUR.map((x, n) => (
          <Pressable key={x.label} testID={`onb-tour-${n}`} onPress={() => pick(n)} className={cn('flex-row items-center gap-1.5 rounded-lg px-2.5 py-1.5 web:transition-colors', n === i ? 'bg-onb-glow/25' : 'web:hover:bg-white/10')}>
            <Icon as={x.icon} size={14} color={n === i ? '#fff' : 'rgba(255,255,255,0.6)'} />
            <Text className={cn('text-sm', n === i ? 'font-medium text-white' : 'text-white/60')}>{t(x.label)}</Text>
          </Pressable>
        ))}
      </View>
      <Rise key={i} className="flex-row items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
        <Icon as={tab.icon} size={22} color="#8b89ff" />
        <Text className="flex-1 leading-5 text-white/80">{t(tab.text)}</Text>
      </Rise>
      <View className="flex-row items-center justify-center gap-1.5"><Icon as={Bot} size={14} color="rgba(255,255,255,0.5)" /><Text className="text-xs text-white/50">{t('Tippe auf einen Tab')}</Text></View>
    </View>
  )
}
