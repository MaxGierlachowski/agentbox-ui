// Tool calls in a chat (docs/design.md, "Tool calls"): one card for two or more calls in a row, collapsed by
// default; its status pills stay visible (waiting for you, running, failed, done). A single call is a one-row card.
// Approvals are never inside: they stay the chat's own row above the composer (PendingPrompt).
import { memo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { AlertCircle, Check, ChevronRight, Hand, Layers, Wrench, type LucideIcon } from 'lucide-react-native'
import type { ThreadMessage, ToolStatus } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { TONE_SURFACE } from '@/components/ui/tone'
import { FileCard } from '@/components/files/FileChip'
import { useChatMono, useToolText } from '@/lib/chat-size'
import { countCalls, dedupeCalls, distinctTools, toolStatus } from '@/lib/tool-group'
import { toolLabel } from '@/lib/tool-label'
import { isWebDesktop as D } from '@/lib/web-input'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'

const SHELL = cn('border border-border bg-muted/30', D ? 'rounded-xl' : 'rounded-2xl')
const PAD = D ? 14 : 16

function StatusIcon({ s }: { s: ToolStatus | undefined }) {
  if (s === 'running') return <View style={{ width: 16, alignItems: 'center' }}><Spinner /></View>
  if (s === 'error') return <Icon as={AlertCircle} size={16} tone="destructive" />
  if (s === 'done') return <Icon as={Check} size={16} tone="success-foreground" />
  return <Icon as={Wrench} size={14} tone="muted-foreground" />
}

const Chevron = ({ open }: { open: boolean }) => <Icon as={ChevronRight} size={16} tone="muted-foreground" style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />

/** What a call did: its technical name, its output, the files it touched. */
function CallDetails({ m }: { m: ThreadMessage }) {
  const mono = useChatMono()
  return (
    <View className="mt-2 gap-2">
      <Text selectable className="text-meta text-muted-foreground" testID="tool-name">{t('Technischer Name')}: <Text className="font-mono text-meta text-muted-foreground">{m.toolName}</Text></Text>
      {!!m.text && <Text selectable className="max-h-72 w-full rounded-md border border-border bg-muted/60 p-2 font-mono" style={mono}>{m.text}</Text>}
      {!!m.files?.length && <View className="gap-1.5">{m.files.map((f) => <FileCard key={f.key} f={f} name={f.name} />)}</View>}
    </View>
  )
}

/** One call: status, what it does, its argument; opens to its details. */
function CallRow({ m, first }: { m: ThreadMessage; first?: boolean }) {
  const tool = useToolText()
  const [open, setOpen] = useState(false)
  const s = toolStatus(m)
  return (
    <View className={cn(!first && 'border-t border-border/70')}>
      <Pressable onPress={() => { haptic('select'); setOpen((o) => !o) }} accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} testID="tool-row"
        className="flex-row items-center gap-2.5 web:transition-colors web:hover:opacity-80" style={{ minHeight: D ? 40 : 44, paddingVertical: 6 }}>
        <StatusIcon s={s} />
        <View className="min-w-0 flex-1">
          <Text className={cn('font-medium', s === 'error' ? 'text-destructive' : 'text-foreground/90')} style={tool}>{t(toolLabel(m.toolName))}</Text>
          {!!m.summary && <Text className="font-mono text-muted-foreground" style={{ fontSize: tool.fontSize - 1, lineHeight: tool.lineHeight - 1 }} numberOfLines={open ? undefined : 1}>{m.summary}</Text>}
        </View>
        <Chevron open={open} />
      </Pressable>
      {open && <View style={{ paddingBottom: 8 }}><CallDetails m={m} /></View>}
    </View>
  )
}

/** A single call: a card of one row. */
export const ToolCard = memo(function ToolCard({ m }: { m: ThreadMessage }) {
  return (
    <View className={SHELL} style={{ paddingHorizontal: PAD, paddingVertical: 2 }} testID="tool-card">
      <CallRow m={m} first />
    </View>
  )
})

type Pill = { key: string; text: string; tone: 'warning' | 'muted' | 'danger' | 'success'; icon: 'spin' | LucideIcon }
const PILL_CLASS: Record<Pill['tone'], string> = {
  warning: TONE_SURFACE.warning,
  muted: 'border-border bg-background',
  danger: TONE_SURFACE.danger,
  success: TONE_SURFACE.success,
}
const PILL_TEXT: Record<Pill['tone'], string> = { warning: 'text-warning-foreground', muted: 'text-foreground/80', danger: 'text-destructive', success: 'text-success-foreground' }
const PILL_ICON = { warning: 'warning-foreground', muted: 'muted-foreground', danger: 'destructive', success: 'success-foreground' } as const

/** Two or more calls in a row. `waiting`: the chat waits for an approval of the user (the row below the card). */
export const ToolGroup = memo(function ToolGroup({ ms: all, waiting = false }: { ms: ThreadMessage[]; waiting?: boolean }) {
  const tool = useToolText()
  const [open, setOpen] = useState(false)
  const ms = dedupeCalls(all)
  const c = countCalls(ms)
  const labels = distinctTools(ms).map((n) => t(toolLabel(n)))
  // Most urgent first: waiting for you, running, failed, done.
  const pills: Pill[] = []
  if (c.running && waiting) pills.push({ key: 'wait', text: t('Wartet auf dich'), tone: 'warning', icon: Hand })
  else if (c.running) pills.push({ key: 'run', text: t('Läuft'), tone: 'muted', icon: 'spin' })
  if (c.error) pills.push({ key: 'err', text: c.error === 1 ? t('1 Fehler') : t('{n} Fehler', { n: c.error }), tone: 'danger', icon: AlertCircle })
  if (c.done) pills.push({ key: 'done', text: t('{n} fertig', { n: c.done }), tone: 'success', icon: Check })
  return (
    <View className={SHELL} style={{ padding: PAD }} testID="tool-group">
      <Pressable onPress={() => { haptic('select'); setOpen((o) => !o) }} accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} testID="tool-group-toggle"
        className="flex-row items-start gap-3 web:hover:opacity-80">
        <View className={cn('items-center justify-center bg-muted', D ? 'rounded-lg' : 'rounded-xl')} style={{ width: D ? 30 : 34, height: D ? 30 : 34 }}>
          <Icon as={Layers} size={D ? 15 : 17} tone="muted-foreground" />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="font-semibold text-foreground" style={tool}>{t('{n} Aufrufe', { n: c.total })}</Text>
          <Text className="text-muted-foreground" style={{ fontSize: tool.fontSize - 1, lineHeight: tool.lineHeight - 1 }} testID="tool-group-tools">{labels.join(' · ')}</Text>
        </View>
        <View style={{ paddingTop: 4 }}><Chevron open={open} /></View>
      </Pressable>
      {pills.length > 0 && (
        <View className="mt-3 flex-row flex-wrap gap-2" testID="tool-group-status">
          {pills.map((p) => (
            <View key={p.key} className={cn('flex-row items-center gap-1.5 rounded-full border px-2.5', PILL_CLASS[p.tone])} style={{ minHeight: D ? 24 : 28, paddingVertical: 2 }}>
              {p.icon === 'spin' ? <Spinner /> : <Icon as={p.icon} size={13} tone={PILL_ICON[p.tone]} />}
              <Text className={cn('text-meta font-medium', PILL_TEXT[p.tone])} maxFontSizeMultiplier={1.3}>{p.text}</Text>
            </View>
          ))}
        </View>
      )}
      {open && <View className="mt-3 border-t border-border/70">{ms.map((m, i) => <CallRow key={m.callId ?? m.key ?? `${m.id ?? 'l'}-${i}`} m={m} first={i === 0} />)}</View>}
    </View>
  )
})
