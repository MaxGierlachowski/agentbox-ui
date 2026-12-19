// The onboarding's right-hand stage (Doop: the desktop frames of feature/agentbox-ui-onboarding): a grid with a
// drifting glow behind glass cards, and one animated scene per step. Every scene fits a 360 × 420 box; the
// screen scales it (phone ≈ 1, desktop ≈ 1.3). Loops stand still when the system asks for less motion.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Platform, Pressable, View, type ViewStyle } from 'react-native'
import { Bell, Bot, CalendarClock, Check, Laptop, LayoutGrid, Mail, MessageSquare, Puzzle, Server, Smartphone, Sparkles, type LucideIcon } from 'lucide-react-native'
import type { LabelColor } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { LABEL_DOT } from '@/lib/places'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { EASE, Orb, lessMotion } from './parts'

export const SCENE = { width: 360, height: 420 }
const GLOW = '#8b89ff'
const MUTED = 'rgba(255,255,255,0.55)'

// ---------- motion ----------

/** 0 → 1 once, after `delay` ms. */
function useIn(delay = 0, ms = 420) {
  const v = useRef(new Animated.Value(lessMotion() ? 1 : 0)).current
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: ms, delay, easing: EASE, useNativeDriver: false }).start() }, [])
  return v
}
/** 0 → 1 over and over (linear), or back and forth (`swing`). */
function useLoop(ms: number, swing = false, delay = 0) {
  const v = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (lessMotion()) return
    const ease = swing ? Easing.inOut(Easing.sin) : Easing.linear
    const a = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: ms, easing: ease, useNativeDriver: false }),
      ...(swing ? [Animated.timing(v, { toValue: 0, duration: ms, easing: ease, useNativeDriver: false })] : []),
    ]))
    a.start()
    return () => a.stop()
  }, [])
  return v
}

/** Enters after `delay`: rises, slides from the right, or pops (scale). */
function In({ delay = 0, from = 'up', children, style }: { delay?: number; from?: 'up' | 'right' | 'pop'; children: ReactNode; style?: ViewStyle }) {
  const v = useIn(delay)
  const move = from === 'pop'
    ? { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }
    : { transform: [from === 'right' ? { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) } : { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }
  return <Animated.View style={[{ opacity: v }, move, style]}>{children}</Animated.View>
}

/** Floats up and down a few pixels. */
function Bob({ ms = 2600, px = 5, children, style }: { ms?: number; px?: number; children: ReactNode; style?: ViewStyle }) {
  const v = useLoop(ms, true)
  return <Animated.View style={[style, { transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-px, px] }) }] }]}>{children}</Animated.View>
}

// ---------- surfaces ----------

/** The stage behind every scene: a faint grid, a slowly drifting glow, a vignette. */
// On the web the grid and glows are CSS gradients: blurred layers and dozens of line views make WebKit crawl.
const WEB_GRID = 'web:bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] web:bg-[length:48px_48px]'
const web = Platform.OS === 'web'

export function Backdrop({ className }: { className?: string }) {
  const drift = useLoop(9000, true)
  const x = drift.interpolate({ inputRange: [0, 1], outputRange: [-60, 60] })
  const y = drift.interpolate({ inputRange: [0, 1], outputRange: [30, -30] })
  return (
    <View pointerEvents="none" className={cn('absolute inset-0 overflow-hidden', WEB_GRID, className)}>
      {!web && Array.from({ length: 40 }, (_, i) => <View key={`v${i}`} className="absolute bottom-0 top-0 w-px bg-white/[0.035]" style={{ left: i * 48 }} />)}
      {!web && Array.from({ length: 30 }, (_, i) => <View key={`h${i}`} className="absolute left-0 right-0 h-px bg-white/[0.035]" style={{ top: i * 48 }} />)}
      <Animated.View style={{ position: 'absolute', left: '50%', top: '45%', width: 720, height: 720, marginLeft: -360, marginTop: -360, transform: [{ translateX: x }, { translateY: y }] }}>
        <View className="h-full w-full rounded-full web:bg-[radial-gradient(circle,rgba(79,70,229,0.4),transparent_65%)]" style={web ? undefined : { backgroundColor: '#4f46e5', opacity: 0.32, filter: 'blur(90px)' }} />
      </Animated.View>
      <Animated.View style={{ position: 'absolute', left: '30%', top: '20%', width: 420, height: 420, transform: [{ translateX: y }, { translateY: x }] }}>
        <View className="h-full w-full rounded-full web:bg-[radial-gradient(circle,rgba(139,137,255,0.2),transparent_65%)]" style={web ? undefined : { backgroundColor: GLOW, opacity: 0.14, filter: 'blur(80px)' }} />
      </Animated.View>
    </View>
  )
}

/** Frosted glass: translucent fill, a light edge, the stage blurred behind it (web). */
function Glass({ className, children, style }: { className?: string; children: ReactNode; style?: ViewStyle }) {
  return <View className={cn('rounded-2xl border border-white/10 bg-white/[0.06] web:backdrop-blur-md', className)} style={[{ boxShadow: '0 12px 32px rgba(0,0,0,0.4)' }, style]}>{children}</View>
}

function Chip({ text, dot, icon }: { text: string; dot?: string; icon?: LucideIcon }) {
  return (
    <Glass className="flex-row items-center gap-2 self-start rounded-full px-3 py-1.5">
      {!!dot && <View className={cn('h-2 w-2 rounded-full', dot)} />}
      {!!icon && <Icon as={icon} size={13} color={GLOW} />}
      <Text className="text-sm text-white">{text}</Text>
    </Glass>
  )
}

/** A dot running along a horizontal or vertical line, over and over. */
function Beam({ length, vertical, delay = 0, lit = true }: { length: number; vertical?: boolean; delay?: number; lit?: boolean }) {
  const v = useLoop(1600, false, delay)
  const at = v.interpolate({ inputRange: [0, 1], outputRange: [0, length - 6] })
  return (
    <View style={vertical ? { width: 2, height: length } : { height: 2, width: length }} className={lit ? 'bg-onb-glow/30' : 'bg-white/10'}>
      {lit && <Animated.View style={{ position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: GLOW, boxShadow: `0 0 10px ${GLOW}`, [vertical ? 'left' : 'top']: -2, [vertical ? 'top' : 'left']: at }} />}
    </View>
  )
}

const Tile = ({ icon, label, glow }: { icon: LucideIcon; label: string; glow?: boolean }) => (
  <View className="items-center gap-2">
    <Glass className={cn('h-20 w-20 items-center justify-center rounded-3xl', glow && 'border-onb-glow/60 bg-onb-glow/15')} style={glow ? { boxShadow: `0 0 40px ${GLOW}66` } : undefined}>
      <Icon as={icon} size={32} color={glow ? GLOW : '#fff'} />
    </Glass>
    <Text className="text-sm text-white/60">{label}</Text>
  </View>
)

// ---------- scenes ----------

export function WelcomeScene() {
  const spin = useLoop(60000)
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  const back = spin.interpolate({ inputRange: [0, 1], outputRange: ['360deg', '0deg'] })
  const chips: [string, string | undefined, LucideIcon | undefined, ViewStyle][] = [
    ['Tisch für Samstag wartet', 'bg-warning', undefined, { top: 40, left: 0 }],
    ['3 Aufgaben laufen', undefined, Bot, { top: 150, right: -10 }],
    ['Reisen übernimmt', 'bg-label-blue', undefined, { top: 255, right: 0 }],
    ['Wochenrückblick fertig', 'bg-success', undefined, { top: 330, left: 10 }],
  ]
  return (
    <View style={SCENE} className="items-center justify-center">
      <Animated.View className="absolute h-[340px] w-[340px] rounded-full border border-dashed border-white/10" style={{ transform: [{ rotate }] }} />
      <Animated.View className="absolute h-[240px] w-[240px] rounded-full border border-dashed border-white/15" style={{ transform: [{ rotate: back }] }} />
      <In from="pop"><Orb label="A" size={120} /></In>
      {chips.map(([text, dot, icon, pos], i) => (
        <In key={text} delay={300 + i * 160} style={{ position: 'absolute', ...pos }}>
          <Bob ms={2400 + i * 500}><Chip text={t(text)} dot={dot} icon={icon} /></Bob>
        </In>
      ))}
    </View>
  )
}

export function ConnectScene({ phone }: { phone: boolean }) {
  const fill = useIn(400, 900)
  const width = fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] })
  return (
    <View style={SCENE} className="flex-row items-center justify-center">
      <In><Tile icon={phone ? Smartphone : Laptop} label={t('Dieses Gerät')} /></In>
      <View className="mx-2 mb-7 h-0.5 w-28 bg-white/10">
        <Animated.View className="h-0.5 bg-success" style={{ width, boxShadow: '0 0 12px #10b981' }} />
        <In from="pop" delay={1200} style={{ position: 'absolute', left: 40, top: -15 }}>
          <View className="h-8 w-8 items-center justify-center rounded-full bg-success" style={{ boxShadow: '0 0 20px #10b98199' }}><Icon as={Check} size={18} color="#fff" /></View>
        </In>
      </View>
      <In delay={200}><Tile icon={Server} label="Agentbox" glow /></In>
    </View>
  )
}

export function HowScene() {
  const card = (icon: LucideIcon, title: string, text: string, accent?: boolean, extra?: ReactNode) => (
    <Glass className="w-80 gap-1.5 p-4">
      <View className="flex-row items-center gap-2.5">
        <View className={cn('h-8 w-8 items-center justify-center rounded-xl', accent ? 'bg-primary' : 'bg-white/10')} style={accent ? { boxShadow: `0 0 24px ${GLOW}88` } : undefined}><Icon as={icon} size={16} color="#fff" /></View>
        <Text className="font-semibold text-white">{t(title)}</Text>
      </View>
      <Text className="text-sm leading-5 text-white/60">{t(text)}</Text>
      {extra}
    </Glass>
  )
  return (
    <View style={SCENE} className="items-center justify-center">
      <In>{card(MessageSquare, 'Du', '„Plan unser Wochenende in Lissabon“')}</In>
      <In delay={350}><Beam length={28} vertical /></In>
      <In delay={450}>{card(Sparkles, 'Dein Assistent', 'Legt eine Karte an und verteilt die Arbeit.', true)}</In>
      <In delay={800}><Beam length={28} vertical delay={400} /></In>
      <In delay={900}>{card(Bot, 'Agenten auf deiner Box', 'Arbeiten parallel und fragen vor dem Buchen.', false, (
        <View className="flex-row gap-1.5 pt-1">
          <In delay={1300}><Chip text={t('Hotels vergleichen')} dot="bg-info" /></In>
          <In delay={1500}><Chip text={t('Flug buchen?')} dot="bg-warning" /></In>
        </View>
      ))}</In>
    </View>
  )
}

/** Types `text` out, then shows the typing dots. */
function useTyped(text: string, start = 600) {
  const [n, setN] = useState(lessMotion() ? text.length : 0)
  useEffect(() => {
    if (lessMotion()) return
    let id: ReturnType<typeof setInterval>
    const first = setTimeout(() => { id = setInterval(() => setN((x) => { if (x >= text.length) clearInterval(id); return Math.min(text.length, x + 1) }), 28) }, start)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [text])
  return text.slice(0, n)
}

export function MatScene({ name }: { name: string }) {
  const ripple = useLoop(2400)
  const typed = useTyped(t('Hi, ich bin {name}. Ich melde mich nur, wenn du wirklich gebraucht wirst.', { name }))
  return (
    <View style={SCENE} className="items-center justify-center gap-4">
      <View className="items-center justify-center">
        <Animated.View className="absolute h-36 w-36 rounded-full border-2 border-onb-glow" style={{ opacity: ripple.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: ripple.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) }] }} />
        <In from="pop"><Orb label={name.slice(0, 1)} size={140} /></In>
      </View>
      <In delay={400}>
        <Glass className="min-h-[72px] w-80 rounded-2xl rounded-tl-sm px-4 py-3">
          <Text className="leading-6 text-white">{typed}<Text className="text-onb-glow"> ●●●</Text></Text>
        </Glass>
      </In>
    </View>
  )
}

const AUTONOMY = {
  cautious: { badge: 'Frage', text: 'Ich habe drei Hotels in Lissabon gefunden. Soll ich sie für dich vergleichen?', actions: ['Vergleichen', 'Später'] },
  normal: { badge: 'Frage', text: 'Ich habe drei Hotels verglichen. Das Memmo Alfama passt am besten. Soll ich zwei Nächte buchen?', actions: ['Buchen', 'Später'] },
  full: { badge: 'Erledigt', text: 'Ich habe das Memmo Alfama für zwei Nächte gebucht. Die Bestätigung liegt in deiner Inbox.', actions: ['Rückgängig'] },
} as const

export function AutonomyScene({ name, level, levelLabel }: { name: string; level: keyof typeof AUTONOMY; levelLabel: string }) {
  const m = AUTONOMY[level]
  return (
    <View style={SCENE} className="justify-center gap-3">
      <View className="flex-row items-center gap-2">
        <Orb label={name.slice(0, 1)} size={28} />
        <Text className="text-xs uppercase tracking-wider text-white/50">{t('So meldet sich {name} bei „{level}“', { name, level: levelLabel })}</Text>
      </View>
      <In key={level}>
        <Glass className="gap-3 p-4">
          <View className="flex-row items-center gap-2">
            <Text className="font-semibold text-white">{name}</Text>
            <View className={cn('rounded-md border px-1.5 py-0.5', level === 'full' ? 'border-success/40 bg-success/15' : 'border-onb-glow/40 bg-onb-glow/15')}><Text className={cn('text-xs', level === 'full' ? 'text-success' : 'text-onb-glow')}>{t(m.badge)}</Text></View>
            <Text className="text-xs text-white/40">10:15</Text>
          </View>
          <Text className="leading-6 text-white/90">{t(m.text)}</Text>
          <View className="flex-row items-center gap-1.5 self-start rounded-lg border border-white/10 px-2 py-1"><Icon as={LayoutGrid} size={13} color={MUTED} /><Text className="text-sm text-white/80">{t('Wochenende Lissabon')}</Text></View>
          <View className="flex-row gap-2">
            {m.actions.map((a, i) => <View key={a} className={cn('rounded-lg px-3 py-1.5', i === 0 ? 'bg-primary' : 'border border-white/15')}><Text className="text-sm font-medium text-white">{t(a)}</Text></View>)}
          </View>
        </Glass>
      </In>
    </View>
  )
}

export type TourTab = { icon: LucideIcon; label: string; text: string }
/** A small app window: the tab bar with a moving highlight, below it a sketch of the tab. */
export function TourScene({ tabs, at, onPick }: { tabs: TourTab[]; at: number; onPick: (n: number) => void }) {
  const line = (text: string, dot?: string) => (
    <View className="flex-row items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-2">
      {dot && <View className={cn('h-1.5 w-1.5 rounded-full', dot)} />}
      <Text className="flex-1 text-xs text-white/85" numberOfLines={1}>{t(text)}</Text>
    </View>
  )
  const bubble = (text: string, me?: boolean) => (
    <View className={cn('max-w-[80%] rounded-2xl px-3 py-2', me ? 'self-end bg-primary' : 'self-start bg-white/10')}><Text className="text-xs text-white">{t(text)}</Text></View>
  )
  const sketch = [
    <View key="board" className="flex-row gap-2">
      {[['Neu', [['Geschenk für Mama', 'bg-label-pink']]], ['Läuft', [['Wochenende Lissabon', 'bg-label-blue'], ['Handwerker fürs Bad', 'bg-label-green']]], ['Fertig', [['Zugtickets Hamburg', 'bg-label-blue']]]].map(([col, cards], c) => (
        <View key={c} className="flex-1 gap-1.5">
          <Text className="text-[10px] font-medium uppercase text-white/45">{t(col as string)}</Text>
          {(cards as string[][]).map(([x, dot], i) => <In key={x} delay={120 + (c + i) * 90}><View className="gap-1 rounded-lg border border-white/10 bg-white/[0.07] p-2"><Text className="text-[11px] text-white" numberOfLines={2}>{t(x)}</Text><View className={cn('h-1 w-6 rounded-full', dot)} /></View></In>)}
        </View>
      ))}
    </View>,
    <View key="chat" className="gap-2">
      <In>{bubble('Wie wird das Wetter in Lissabon?', true)}</In>
      <In delay={350}>{bubble('Sonnig, 24 Grad am Samstag. Perfekt für Alfama.')}</In>
      <In delay={700}>{bubble('Danke!', true)}</In>
    </View>,
    <View key="inbox" className="gap-1.5">
      <In>{line('Fertig: Wochenrückblick', 'bg-success')}</In>
      <In delay={150}>{line('Frage: Flug um 9:40 buchen?', 'bg-warning')}</In>
      <In delay={300}>{line('Erinnerung: Herr Berger zurückrufen', 'bg-info')}</In>
    </View>,
    <View key="skills" className="flex-row flex-wrap gap-2">
      {['Kalender', 'Gmail', 'Notion', 'Wetter', 'Wochenrückblick', 'Reiseplanung'].map((x, i) => <In key={x} from="pop" delay={i * 80}><View className="flex-row items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5"><View className="h-1.5 w-1.5 rounded-full bg-success" /><Text className="text-xs text-white/85">{t(x)}</Text></View></In>)}
    </View>,
    <View key="plugins" className="flex-row gap-2">
      {[[Mail, 'Mail'], [CalendarClock, 'Kalender'], [Puzzle, 'Mehr']].map(([ic, x], i) => <In key={x as string} from="pop" delay={i * 120} style={{ flex: 1 }}><View className="h-24 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.06]"><Icon as={ic as LucideIcon} size={22} color={GLOW} /><Text className="text-xs text-white/80">{t(x as string)}</Text></View></In>)}
    </View>,
  ]
  return (
    <View style={SCENE} className="justify-center gap-4">
      <Glass className="overflow-hidden">
        <View className="flex-row items-center gap-1.5 border-b border-white/10 px-3 py-2.5">
          {['bg-red-400', 'bg-yellow-400', 'bg-green-400'].map((c) => <View key={c} className={cn('h-2 w-2 rounded-full', c)} />)}
        </View>
        <View className="flex-row gap-0.5 px-2 pt-2">
          {tabs.map((x, n) => (
            <Pressable key={x.label} testID={`onb-tour-${n}`} onPress={() => onPick(n)} className={cn('h-7 flex-row items-center gap-1 rounded-lg border px-1.5 web:transition-colors web:duration-300', n === at ? 'border-onb-glow bg-onb-glow/25' : 'border-transparent')} style={n === at ? { boxShadow: `0 0 16px ${GLOW}88` } : undefined}>
              <Icon as={x.icon} size={11} color={n === at ? '#fff' : MUTED} />
              <Text className={cn('text-[10px]', n === at ? 'font-medium text-white' : 'text-white/55')} numberOfLines={1}>{t(x.label)}</Text>
            </Pressable>
          ))}
        </View>
        <In key={at} style={{ padding: 12, minHeight: 160 }}>{sketch[at]}</In>
      </Glass>
      <In key={`t${at}`}>
        <View className="flex-row items-start gap-3 px-1">
          <Icon as={tabs[at].icon} size={20} color={GLOW} />
          <Text className="flex-1 leading-6 text-white/85">{t(tabs[at].text)}</Text>
        </View>
      </In>
    </View>
  )
}

/** A board of the new project: its labels in the header, cards of a label switched off fade out. */
export function ProjectScene({ project, labels, on }: { project: string; labels: { name: string; color: LabelColor }[]; on: string[] }) {
  const cards: [string, string, number][] = [['Präsentation für Montag', 'Arbeit', 0], ['Geschenk für Mama', 'Familie', 0], ['Wochenende Lissabon', 'Reisen', 1], ['Handwerker fürs Bad', 'Haushalt', 1], ['Zugtickets Hamburg', 'Reisen', 2]]
  const color = (n: string) => labels.find((l) => l.name === n)?.color ?? 'gray'
  return (
    <View style={SCENE} className="justify-center">
      <Glass className="overflow-hidden">
        <View className="flex-row flex-wrap items-center gap-1.5 border-b border-white/10 p-3">
          <Text className="mr-1 font-semibold text-white" numberOfLines={1}>{project || t('Projekt')}</Text>
          {labels.filter((l) => on.includes(l.name)).map((l) => <In key={l.name} from="pop"><View className="flex-row items-center gap-1 rounded-full border border-white/10 px-2 py-0.5"><View className={cn('h-1.5 w-1.5 rounded-full', LABEL_DOT[l.color])} /><Text className="text-[11px] text-white/80">{t(l.name)}</Text></View></In>)}
        </View>
        <View className="flex-row gap-2 p-3">
          {['New', 'Doing', 'Done'].map((col, c) => (
            <View key={col} className="flex-1 gap-1.5">
              <Text className="text-[11px] font-medium text-white/50">{col}</Text>
              {cards.filter((x) => x[2] === c).map(([title, label], i) => (
                <In key={title} delay={200 + (c * 2 + i) * 90}>
                  <View className={cn('gap-1 rounded-lg border border-white/10 bg-white/[0.06] p-2 web:transition-opacity web:duration-300', !on.includes(label) && 'opacity-20')}>
                    <Text className="text-[11px] font-medium text-white" numberOfLines={2}>{t(title)}</Text>
                    <View className="flex-row items-center gap-1"><View className={cn('h-1.5 w-1.5 rounded-full', LABEL_DOT[color(label)])} /><Text className="text-[10px] text-white/60">{t(label)}</Text></View>
                  </View>
                </In>
              ))}
            </View>
          ))}
        </View>
      </Glass>
    </View>
  )
}

/** Mat in the middle, the add-ons around it; the picked ones light up and get a running beam. */
export function ToolsScene({ name, tools }: { name: string; tools: { id: string; name: string; on: boolean }[] }) {
  const spots = [{ x: -120, y: -130 }, { x: 120, y: -130 }, { x: -120, y: 130 }, { x: 120, y: 130 }]
  const shown = tools.slice(0, 4)
  return (
    <View style={SCENE} className="items-center justify-center">
      {shown.map((tool, i) => {
        const { x, y } = spots[i]
        const len = Math.hypot(x, y) - 70
        const angle = `${(Math.atan2(y, x) * 180) / Math.PI}deg`
        // A bar through the hub's centre, rotated about it; the beam fills its outer half past the orb.
        const half = len + 50
        return (
          <View key={tool.id} className="absolute h-0.5" style={{ left: SCENE.width / 2 - half, top: SCENE.height / 2 - 1, width: half * 2, transform: [{ rotate: angle }] }}>
            <View className="absolute" style={{ left: half + 50 }}><Beam length={len} lit={tool.on} delay={i * 300} /></View>
          </View>
        )
      })}
      <Orb label={name.slice(0, 1)} size={84} />
      {shown.map((tool, i) => (
        <In key={tool.id} delay={150 + i * 120} style={{ position: 'absolute', left: SCENE.width / 2 + spots[i].x - 70, top: SCENE.height / 2 + spots[i].y - 24 }}>
          <Glass className={cn('h-12 w-[140px] flex-row items-center gap-2 px-3 web:transition-all web:duration-300', tool.on ? 'border-onb-glow/70 bg-onb-glow/20' : 'opacity-50')} style={tool.on ? { boxShadow: `0 0 28px ${GLOW}77` } : undefined}>
            <Icon as={Puzzle} size={16} color={tool.on ? GLOW : MUTED} />
            <Text className="flex-1 text-sm font-medium text-white" numberOfLines={1}>{tool.name}</Text>
          </Glass>
        </In>
      ))}
    </View>
  )
}

/** Notifications slide in one after another; the dock icon counts them. */
export function NotifyScene({ items }: { items: [string, string][] }) {
  const [count, setCount] = useState(lessMotion() ? items.length : 0)
  useEffect(() => {
    if (lessMotion()) return
    const ids = items.map((_, i) => setTimeout(() => setCount(i + 1), 500 + i * 650))
    return () => ids.forEach(clearTimeout)
  }, [])
  return (
    <View style={SCENE} className="justify-center gap-2.5">
      {items.map(([title, text], i) => (
        <In key={title} from="right" delay={300 + i * 650}>
          <Glass className="flex-row items-center gap-3 p-3" style={{ marginLeft: i * 8, marginRight: -i * 8 }}>
            <View className="h-9 w-9 items-center justify-center rounded-xl bg-primary"><Text className="font-bold text-white">A</Text></View>
            <View className="flex-1">
              <View className="flex-row justify-between"><Text className="text-[10px] uppercase tracking-wider text-white/50">Agentbox</Text><Text className="text-[10px] text-white/40">{i === 0 ? t('jetzt') : t('vor {n} Min', { n: i * 4 + 2 })}</Text></View>
              <Text className="text-sm font-semibold text-white" numberOfLines={1}>{t(title)}</Text>
              <Text className="text-sm text-white/60" numberOfLines={1}>{t(text)}</Text>
            </View>
          </Glass>
        </In>
      ))}
      <In delay={200} style={{ alignSelf: 'center', marginTop: 28 }}>
        <Glass className="flex-row gap-2 rounded-2xl p-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} className={cn('h-10 w-10 items-center justify-center rounded-xl', i === 2 ? 'bg-primary' : 'bg-white/10')}>
              {i === 2 && <Text className="font-bold text-white">A</Text>}
              {i === 2 && count > 0 && <In key={count} from="pop" style={{ position: 'absolute', top: -6, right: -6 }}><View className="h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1"><Text className="text-[11px] font-bold text-white">{count}</Text></View></In>}
            </View>
          ))}
        </Glass>
      </In>
    </View>
  )
}

export function DevicesScene() {
  return (
    <View style={SCENE} className="flex-row items-center justify-center gap-3">
      <In><Glass className="h-32 w-44 items-center justify-center gap-2 rounded-2xl"><Icon as={Laptop} size={34} color="#fff" /><Text className="text-xs text-white/60">{t('Rechner')}</Text></Glass></In>
      <In delay={300}><Beam length={56} /></In>
      <In delay={500}>
        <Bob ms={2200}>
          <Glass className="h-44 w-24 gap-1.5 rounded-[22px] border-onb-glow/50 p-2.5 pt-5" style={{ boxShadow: `0 0 36px ${GLOW}55` }}>
            {[1, 0.7, 0.85, 0.6].map((w, i) => <View key={i} className="h-5 rounded-md bg-white/10" style={{ width: `${w * 100}%` }} />)}
            <View className="mt-auto h-1 w-8 self-center rounded-full bg-white/30" />
          </Glass>
        </Bob>
      </In>
    </View>
  )
}

const CONFETTI = ['#8b89ff', '#f472b6', '#34d399', '#fbbf24', '#60a5fa']
function Piece({ i }: { i: number }) {
  const v = useIn(200 + (i % 5) * 40, 1100)
  const angle = (i / 16) * Math.PI * 2
  const r = 120 + (i % 3) * 30
  return (
    <Animated.View style={{ position: 'absolute', width: 7, height: 7, borderRadius: 2, backgroundColor: CONFETTI[i % CONFETTI.length], opacity: v.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0.7] }), transform: [
      { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(angle) * r] }) },
      { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(angle) * r] }) },
      { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${180 + i * 25}deg`] }) },
    ] }} />
  )
}

export function ReadyScene({ name }: { name: string }) {
  return (
    <View style={SCENE} className="items-center justify-center">
      {Array.from({ length: 16 }, (_, i) => <Piece key={i} i={i} />)}
      <In from="pop"><Bob ms={3000} px={4}><Orb label={name.slice(0, 1)} size={150} /></Bob></In>
    </View>
  )
}
