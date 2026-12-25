// Small parts the prototype's screens share, in the app's own look.
import { createElement, useEffect, useRef, useState, type ReactNode } from 'react'
// @ts-expect-error the app carries no types for react-dom
import { createPortal } from 'react-dom'
import { Pressable, View } from 'react-native'
import Svg, { Defs, Path, Rect } from 'react-native-svg'
import { ArrowUpRight, Check, LoaderCircle, Lock, X, type LucideIcon } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BRANDS } from './brands'
import { account } from './state'

const CSS = `
@keyframes pr-rise { from { opacity: 0; transform: translateY(12px) } }
@keyframes pr-fade { from { opacity: 0 } }
@keyframes pr-page { from { opacity: 0; transform: translateX(36px) } }
@keyframes pr-spin { to { transform: rotate(360deg) } }
@keyframes pr-dot { 30% { opacity: 1; transform: translateY(-3px) } 0%, 60%, 100% { opacity: .35 } }
@keyframes pr-orb { 50% { transform: scale(.9); filter: brightness(1.25) } }
@keyframes pr-check { from { transform: scale(0) } 60% { transform: scale(1.2) } }
@keyframes pr-sheen { to { transform: translateX(220%) } }
[data-pr="rise"] { animation: pr-rise .45s cubic-bezier(.16,1,.3,1) backwards }
[data-pr="fade"] { animation: pr-fade .35s ease-out }
[data-pr="page"] { animation: pr-page .28s cubic-bezier(.16,1,.3,1) }
[data-pr="spin"] { animation: pr-spin 1s linear infinite }
[data-pr="check"] { animation: pr-check .35s ease-out }
.pr-orb { position: relative; border-radius: 50%; flex-shrink: 0; background: conic-gradient(from 210deg, #7c7aff, #c4c3ff, #4f39f6, #7c7aff); box-shadow: 0 0 0 1px rgba(255,255,255,.12) inset, 0 0 18px -2px rgba(124,122,255,.35) }
.pr-orb::after { content: ''; position: absolute; inset: 22%; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #fff 0, rgba(255,255,255,.6) 25%, rgba(255,255,255,0) 70%) }
.pr-orb[data-busy="1"] { animation: pr-orb 1.6s ease-in-out infinite }
.pr-dots i { display: inline-block; width: 6px; height: 6px; margin-right: 4px; border-radius: 50%; background: hsl(var(--muted-foreground)); animation: pr-dot 1.2s infinite }
.pr-dots i:nth-child(2) { animation-delay: .15s } .pr-dots i:nth-child(3) { animation-delay: .3s }
.pr-bar { height: 6px; border-radius: 99px; overflow: hidden; background: rgba(255,255,255,.1) }
.pr-bar > i { position: relative; display: block; height: 100%; border-radius: 99px; overflow: hidden; background: linear-gradient(90deg, #7c7aff, #c4c3ff); box-shadow: 0 0 16px rgba(124,122,255,.35); transition: width .7s }
.pr-bar > i::after { content: ''; position: absolute; inset: 0; width: 45%; background: linear-gradient(90deg, transparent, rgba(255,255,255,.6), transparent); transform: translateX(-100%); animation: pr-sheen 1.8s ease-in-out infinite }
.pr-time { font: 500 16px 'Geist Variable', sans-serif; color: hsl(var(--foreground)); background: hsl(var(--muted)); border: 1px solid hsl(var(--border)); border-radius: 8px; height: 40px; padding: 0 8px; color-scheme: dark }
@media (prefers-reduced-motion: reduce) { [data-pr]:not([data-pr="spin"]), .pr-orb, .pr-bar > i::after { animation: none !important } }
`
if (typeof document !== 'undefined') document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }))

/** An enter animation from the styles above. */
export const anim = (kind: 'rise' | 'fade' | 'page' | 'spin' | 'check', delay = 0) => ({ dataSet: { pr: kind }, ...(delay ? { style: { animationDelay: `${delay}ms` } } : {}) }) as object

export const Orb = ({ size = 28, busy }: { size?: number; busy?: boolean }) => createElement('span', { className: 'pr-orb', 'data-busy': busy ? '1' : undefined, 'aria-hidden': true, style: { width: size, height: size, display: 'inline-block' } })
export const Bar = ({ value }: { value: number }) => createElement('div', { className: 'pr-bar', role: 'progressbar', 'aria-valuenow': Math.round(value * 100) }, createElement('i', { style: { width: `${Math.max(3, value * 100)}%` } }))
export const Dots = () => createElement('span', { className: 'pr-dots', 'aria-label': 'Ace is writing', style: { padding: '8px 0' } }, createElement('i'), createElement('i'), createElement('i'))

export function useNow(ms = 400) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

export function Mark({ brand, icon, size = 36 }: { brand?: string; icon?: LucideIcon; size?: number }) {
  return (
    <View className="items-center justify-center rounded-lg border border-border bg-muted" style={{ width: size, height: size }}>
      {brand && BRANDS[brand]
        ? <Svg width={size / 2} height={size / 2} viewBox="0 0 24 24"><Path d={BRANDS[brand]} fill={brand === 'claude' ? '#D97757' : 'hsl(var(--foreground))'} /></Svg>
        : icon ? <Icon as={icon} size={size / 2} /> : null}
    </View>
  )
}

/** Text that appears word by word; **bold** is kept. */
export function Say({ text, live, onDone, className }: { text: string; live?: boolean; onDone?: () => void; className?: string }) {
  const words = text.split(/(\s+)/)
  const [n, setN] = useState(live ? 0 : words.length)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (!live) { done.current?.(); return }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(words.length); done.current?.(); return }
    let i = 0
    const t = setInterval(() => { i += 2; setN(i); if (i >= words.length) { clearInterval(t); done.current?.() } }, 34)
    return () => clearInterval(t)
  }, [text])
  const parts = words.slice(0, n).join('').split('**')
  return <Text className={cn('text-touch leading-relaxed', className)}>{parts.map((p, i) => (i % 2 ? <Text key={i} className="font-semibold text-foreground">{p}</Text> : p))}</Text>
}

export type Work = { text: string; ms?: number }
/** What happens, line by line, each with a spinner until it is done. */
export function Working({ steps, onDone }: { steps: string[]; onDone: () => void }) {
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (at >= steps.length) { const t = setTimeout(onDone, 350); return () => clearTimeout(t) }
    const t = setTimeout(() => setAt(at + 1), 750 + (at % 2) * 250)
    return () => clearTimeout(t)
  }, [at])
  return (
    <View className="gap-2.5 py-1" accessibilityLiveRegion="polite">
      {steps.slice(0, at + 1).map((s, i) => (
        <View key={s} className="flex-row items-center gap-2.5" {...anim('rise')}>
          {i < at ? <View {...anim('check')}><Icon as={Check} size={16} tone="success" /></View> : <View {...anim('spin')}><Icon as={LoaderCircle} size={16} tone="primary" /></View>}
          <Text className={cn('flex-1 text-sm', i < at && 'text-muted-foreground')}>{s}</Text>
        </View>
      ))}
    </View>
  )
}

/** A window of another service, simulated: a sign in the prototype does not really do. */
export function FakeWindow({ host, brand, icon, title, children, action, onDone, onClose }: { host: string; brand?: string; icon?: LucideIcon; title: string; children?: ReactNode; action: string; onDone: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  // Into the page itself: inside a scroll view, fixed would mean the scroll view.
  return createPortal(
    <View className="items-center justify-center p-5" style={{ position: 'fixed' as never, top: 0, right: 0, bottom: 0, left: 0, zIndex: 50000, backgroundColor: 'rgba(0,0,0,.6)' }} {...anim('fade')}>
      <Pressable accessibilityLabel="Close" className="absolute inset-0" onPress={onClose} />
      <View className="w-full max-w-[400px] overflow-hidden rounded-2xl border border-border bg-card" {...anim('rise')} accessibilityViewIsModal testID="fake-window">
        <View className="flex-row items-center gap-2 border-b border-border bg-muted px-3 py-1">
          <Icon as={Lock} size={12} tone="muted-foreground" />
          <Text className="flex-1 text-xs text-muted-foreground">{host}</Text>
          <Text className="rounded bg-warning/20 px-1.5 py-0.5 text-meta text-warning-foreground">Simulated</Text>
          <Button variant="ghost" size="icon-sm" onPress={onClose} accessibilityLabel="Close window"><Icon as={X} size={16} /></Button>
        </View>
        <View className="items-center gap-4 p-6">
          <Mark brand={brand} icon={icon} size={56} />
          <Text className="text-center text-lg font-semibold leading-snug">{title}</Text>
          {children}
          <Button className="w-full" disabled={busy} onPress={() => { setBusy(true); setTimeout(onDone, 900) }}>
            {busy && <View {...anim('spin')}><Icon as={LoaderCircle} size={16} tone="primary-foreground" /></View>}
            <Text>{busy ? 'One moment' : action}</Text>
          </Button>
          <Button variant="ghost" className="w-full" onPress={onClose}><Text>Cancel</Text></Button>
        </View>
      </View>
    </View>,
    document.body,
  )
}

/** Leads out of the box to the Agentbox account (the dashboard). */
export function AccountHint({ text, links }: { text: string; links: [label: string, page: 'boxes' | 'access' | 'billing' | 'account'][] }) {
  return (
    <View className="gap-2 rounded-xl border border-primary/25 bg-primary/10 px-4 py-3" testID="account-hint">
      <Text className="text-sm text-muted-foreground">{text}</Text>
      <View className="flex-row flex-wrap gap-x-5 gap-y-1">
        {links.map(([label, page]) => (
          <Pressable key={label} accessibilityRole="link" onPress={() => account(page)} className="min-h-9 flex-row items-center gap-1">
            <Text className="text-sm font-medium text-primary">{label}</Text><Icon as={ArrowUpRight} size={14} tone="primary" />
          </Pressable>
        ))}
      </View>
    </View>
  )
}

/** A made-up QR code: it looks right and leads nowhere. */
export function FakeQr({ size = 168 }: { size?: number }) {
  const n = 25
  const finder = (x: number, y: number) => [[0, 0], [n - 7, 0], [0, n - 7]].some(([a, b]) => x >= a - 1 && x <= a + 7 && y >= b - 1 && y <= b + 7)
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!finder(x, y) && ((x * 7 + y * 13 + x * y * 3 + ((x ^ y) % 5)) % 7) % 2 === 0) d += `M${x + 3} ${y + 3}h1v1h-1z`
  const eye = (x: number, y: number) => `M${x + 3} ${y + 3}h7v7h-7zM${x + 4} ${y + 4}v5h5v-5zM${x + 5} ${y + 5}h3v3h-3z`
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${n + 6} ${n + 6}`} accessibilityLabel="Example QR code">
      
      <Rect width={n + 6} height={n + 6} rx={2} fill="#fff" />
      <Path d={d + eye(0, 0) + eye(n - 7, 0) + eye(0, n - 7)} fill="#09090b" fillRule="evenodd" />
    </Svg>
  )
}
