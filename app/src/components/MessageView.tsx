import { ReadAloud } from './ReadAloud'
import { memo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { showAgents } from '@/lib/nav'
import { AlertTriangle, Archive, Bell, Bot, Check, ChevronRight, Clock, CornerDownRight, FileText, Hourglass, MessagesSquare, RotateCcw, ShieldCheck, Undo2, Webhook, Wrench, X, Zap, type LucideIcon } from 'lucide-react-native'
import type { AgentChip, AgentNotice, Attachment, BoxNotice, ThreadMessage } from '@shared/types'
import { stripMediaTags } from '@shared/media-tags'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Markdown } from './Markdown'
import { MediaAudio, MediaImage } from './Media'
import { FileCard } from './files/FileChip'
import { AGENT_STATE, agentStateLabel } from './status'
import { retryOutbox, undoBotAction, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { clock, t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { isWebDesktop as D } from '@/lib/web-input'
import { useChatMono, useChatText } from '@/lib/chat-size'
import { shadow } from '@/lib/shadow'
import { agentIcon, agentKindLabel } from '@/lib/agents'
import { BotAvatar, actionText } from './chat/BotPost'
import { SuggestionPost } from './chat/SuggestionPost'
import { Button } from '@/components/ui/button'
import { outboxLabel, outboxReason } from '@/lib/outbox-label'
import { toolLabel } from '@/lib/tool-label'
import { useCan } from '@/lib/me'
import { useOtherName } from '@/lib/people'

// Desktop: hover reveals an assistant message's time (CSS for data-hk-msg / data-hk-ts in PlatformShell.web.tsx).
const HOVER_MSG = D ? ({ dataSet: { hkMsg: '' } } as object) : {}
const HOVER_TS = D ? ({ dataSet: { hkTs: '' } } as object) : {}

function ToolChip({ m }: { m: ThreadMessage }) {
  const mono = useChatMono()
  const [open, setOpen] = useState(false)
  return (
    <View className="items-start">
      <Pressable onPress={() => { haptic('select'); setOpen((o) => !o) }} accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} testID="tool-row"
        className={cn('max-w-full flex-row items-center gap-1.5 rounded-md border border-border bg-muted/50 web:transition-colors', D ? 'px-2 py-1 web:hover:bg-muted' : 'min-h-9 px-2.5 py-1.5')}>
        <Icon as={Wrench} size={12} tone="muted-foreground" />
        <Text className="shrink text-xs text-muted-foreground" numberOfLines={1}>{t(toolLabel(m.toolName))}{m.summary ? ` · ${m.summary}` : ''}</Text>
        <Icon as={ChevronRight} size={12} tone="muted-foreground" style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
      </Pressable>
      {open && <Text selectable className="mt-1.5 text-meta text-muted-foreground" testID="tool-name">{t('Technischer Name')}: <Text className="font-mono text-meta text-muted-foreground">{m.toolName}</Text></Text>}
      {open && !!m.text && <Text selectable className="mt-1.5 max-h-72 w-full rounded-md border border-border bg-muted/60 p-2 font-mono" style={mono}>{m.text}</Text>}
      {open && !!m.files?.length && <View className="mt-1.5 gap-1.5">{m.files.map((f) => <FileCard key={f.key} f={f} name={f.name} />)}</View>}
    </View>
  )
}

const EVENT_ICON: Record<string, LucideIcon> = { webhook: Webhook, cron: Clock, scheduled: Clock, process: Zap, delegation: Zap, limit: Hourglass, paseo: Bot, box: MessagesSquare }
const EVENT_LABEL: Record<string, string> = { webhook: 'Webhook', cron: 'Cron', scheduled: 'Geplanter Lauf', process: 'Hintergrundprozess', delegation: 'Subagent', compaction: 'Kontext verdichtet', limit: 'Limit vorbei', paseo: 'Paseo-Agent', box: 'Andere Boxen' }

/** What happened to an agent, in the app's language (server/src/user-markers.mjs agentNotice). */
function agentLine(a: AgentNotice) {
  const title = a.title || t('Ein Agent')
  switch (a.state) {
    case 'finished': return t('„{title}“ ist fertig', { title })
    case 'error': return t('„{title}“ hat mit einem Fehler angehalten', { title })
    case 'limit': return t('„{title}“ hat ein Limit erreicht', { title })
    case 'canceled': return t('„{title}“ wurde abgebrochen', { title })
    case 'permission': return a.detail ? t('„{title}“ wartet auf eine Freigabe: {detail}', { title, detail: a.detail }) : t('„{title}“ wartet auf eine Freigabe', { title })
    case 'closed': return t('„{title}“ wurde geschlossen', { title })
    default: return t('„{title}“ hat sich gemeldet', { title })
  }
}

/** What came of a question to another box (server/src/boxes/ace.mjs). */
function boxLine({ from, name, state, decision }: BoxNotice) {
  const person = from || name
  if (decision) return `${person}: ${decision === 'yes' ? t('Ja, bitte.') : t('Nein, bitte nicht.')}`
  switch (state) {
    case 'answered': return t('{name} hat geantwortet', { name: person })
    case 'input': return t('{person} fragt zurück', { person })
    case 'declined': return t('Abgelehnt von {person}', { person })
    case 'expired': return `${name}: ${t('Abgelaufen@@box')}`
    default: return `${name}: ${t('Beendet@@box')}`
  }
}

function EventCard({ m }: { m: ThreadMessage }) {
  const chat = useChatText({ smaller: D ? 0 : 1 })
  const [open, setOpen] = useState(false)
  const ev = m.event!
  return (
    <View className="rounded-xl border border-border bg-muted/30">
      <Pressable accessibilityRole="button" onPress={() => setOpen((o) => !o)} className={cn('flex-row items-start gap-2 px-3 py-2', !D && 'min-h-12')}>
        <Icon as={EVENT_ICON[ev.source] || Bell} size={14} tone="muted-foreground" style={{ marginTop: 2 }} />
        <View className="flex-1">
          <Text className="text-meta text-muted-foreground" numberOfLines={1}>{t(EVENT_LABEL[ev.source] || 'Event')}{ev.route ? ` · ${ev.route}` : ''}{m.ts ? `  ·  ${clock(m.ts)}` : ''}</Text>
          <Text className="mt-0.5 font-medium text-foreground/90" style={chat} numberOfLines={ev.agents ? ev.agents.length * 2 : 2}>{ev.agents ? ev.agents.map(agentLine).join('\n') : ev.box ? boxLine(ev.box) : ev.title}</Text>
        </View>
        {!!m.text && <Icon as={ChevronRight} size={14} tone="muted-foreground" style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />}
      </Pressable>
      {open && !!m.text && <View className="border-t border-border px-3 py-2"><Markdown chat text={m.text} /></View>}
    </View>
  )
}

/** The system bot's message at the top of a thread it started (ADR 0032): its tile, its name, the full text. */
function BotNote({ m, sessionId }: { m: ThreadMessage; sessionId: string }) {
  // His first message, when it suggests something: with the same answers as in the Chat tab.
  const post = useStore((s) => (m.key === 'system-bot' ? s.quick.items[sessionId] : undefined))
  const name = m.event!.title || 'Ace'
  const actions = m.event!.actions || []
  return (
    <View className="flex-row items-start gap-2.5" testID="bot-note">
      <BotAvatar name={name} size={28} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-meta text-muted-foreground" numberOfLines={1}>{name} · {t('System-Bot')}{m.ts ? `  ·  ${clock(m.ts)}` : ''}</Text>
        {!!m.text && <Markdown chat text={m.text} />}
        {!!post?.bot?.suggestion && <View className="mt-2"><SuggestionPost item={post} /></View>}
        {/* What it did in this turn of the conversation (ADR 0034), each undoable like in its posts. */}
        {actions.length > 0 && (
          <View className="mt-1 gap-1" testID="bot-note-actions">
            {actions.map((a) => (
              <View key={a.id} className="flex-row flex-wrap items-center gap-2">
                <Icon as={a.undone ? Undo2 : Check} size={12} tone="muted-foreground" />
                <Text className={cn('text-label text-muted-foreground', a.undone && 'line-through')}>{actionText(a)}{a.title ? ` · ${a.title}` : ''}</Text>
                {a.undoable && !a.undone && (
                  <Button variant="outline" size="sm" onPress={() => undoBotAction(a.id).catch(() => {})} testID={`bot-note-undo-${a.id}`}>
                    <Icon as={Undo2} size={14} /><Text>{t('Rückgängig')}</Text>
                  </Button>
                )}
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  )
}

/** An agent started or steered at this point of the chat (role 'agent'); live state from the chat's agent chips. */
function AgentInline({ m, chips, sessionId }: { m: ThreadMessage; chips: AgentChip[]; sessionId: string }) {
  const p = m.agent!
  const chip = p.agentId ? chips.find((c) => c.id === p.agentId) : undefined
  const st = AGENT_STATE[chip?.state || 'unknown'] || AGENT_STATE.unknown
  const title = chip?.title || p.title || p.ref.slice(0, 8)
  const who = chip ?? { provider: p.provider, providerLabel: p.providerLabel, kind: p.kind ?? null, account: p.account ?? null }
  const open = () => p.agentId && showAgents(sessionId, p.agentId)
  if (p.action !== 'create') {
    const ActionIcon = p.action === 'archive' ? Archive : p.action === 'permission' ? ShieldCheck : CornerDownRight
    const what = p.action === 'archive' ? t('Agent „{title}“ archiviert', { title }) : p.action === 'permission' ? t('Freigabe für „{title}“ beantwortet', { title }) : t('Nachricht an „{title}“', { title })
    return (
      <Pressable accessibilityRole="button" onPress={open} className="min-h-10 flex-row items-center gap-2 py-1">
        <Icon as={ActionIcon} size={14} tone="muted-foreground" />
        <Text className="flex-1 text-xs text-muted-foreground" numberOfLines={2}>{what}{p.text ? ` – ${p.text}` : ''}</Text>
      </Pressable>
    )
  }
  // The agents and background tasks under this one, as a small tree (the full tree is behind "Alle Agents ansehen").
  const children = chips.filter((c) => p.agentId && c.successorOf === p.agentId)
  const tasks = chip?.backgroundTasks || 0
  return (
    <View className={cn('overflow-hidden rounded-xl border border-border bg-card', D && 'max-w-md')} style={shadow('xs')} testID="agent-tree-card">
      <Pressable accessibilityRole="button" onPress={open} className={cn('flex-row items-center gap-3 px-3 py-2.5 active:bg-accent web:transition-colors web:hover:bg-accent/50', !D && 'min-h-14')}>
        <View className="h-8 w-8 items-center justify-center rounded-lg border border-border/60 bg-muted"><Icon as={agentIcon(who)} size={16} tone="muted-foreground" /></View>
        <View className="flex-1">
          <Text className="text-sm font-medium" numberOfLines={1}>{title}</Text>
          <View className="flex-row items-center gap-1.5">
            <View className={cn('h-1.5 w-1.5 rounded-full', st.dot)} />
            <Text className={cn('text-xs text-muted-foreground', st.text)}>{agentKindLabel(who)} · {chip ? agentStateLabel(chip) : st.label}{who.provider !== 'hermes' && p.account ? ` · ${p.account}` : ''}</Text>
          </View>
        </View>
        <Icon as={ChevronRight} size={16} tone="muted-foreground" />
      </Pressable>
      {(children.length > 0 || tasks > 0) && (
        <View className="ml-7 border-l border-border pb-1.5 pl-3">
          {children.map((c) => (
            <Pressable accessibilityRole="button" key={c.id} onPress={() => showAgents(sessionId, c.id)} className="min-h-8 flex-row items-center gap-2 pr-3 active:bg-accent">
              <View className={cn('h-1.5 w-1.5 rounded-full', (AGENT_STATE[c.state] || AGENT_STATE.unknown).dot)} />
              <Text className="flex-1 text-xs" numberOfLines={1}>{c.title || c.id.slice(0, 8)}</Text>
              <Text className="text-meta text-muted-foreground">{agentStateLabel(c)}</Text>
            </Pressable>
          ))}
          {tasks > 0 && <Text className="min-h-8 py-2 text-xs text-muted-foreground">{t('{n} im Hintergrund', { n: tasks })}</Text>}
        </View>
      )}
      {(children.length > 0 || tasks > 0) && (
        <Pressable accessibilityRole="button" onPress={() => showAgents(sessionId)} className="min-h-9 flex-row items-center justify-center gap-1 border-t border-border active:bg-accent">
          <Text className="text-xs font-medium text-primary">{t('Alle Agents ansehen')}</Text>
        </Pressable>
      )}
    </View>
  )
}

export function Attachments({ atts, onImage }: { atts: Attachment[]; onImage: (uri: string, source: string) => void }) {
  if (!atts.length) return null
  return (
    <View className="mt-2 items-start gap-2">
      {atts.map((a) => (a.kind === 'image' ? <MediaImage key={a.url} url={a.url} onOpen={onImage} />
        : a.kind === 'audio' ? <MediaAudio key={a.url} url={a.url} />
          : a.file ? <FileCard key={a.file.key} f={a.file} name={a.name} />
            : (
              <View key={a.name} className="flex-row items-center gap-1.5 rounded-md border border-border px-2 py-1">
                <Icon as={FileText} size={14} tone="muted-foreground" /><Text className="text-xs text-muted-foreground" numberOfLines={1}>{a.name}</Text>
              </View>
            )))}
    </View>
  )
}

/** What a plugin item's chat message carried besides the user's words (ADR 0046): folded, shown on demand. */
function ContextNote({ text }: { text: string }) {
  const mono = useChatMono()
  const [open, setOpen] = useState(false)
  return (
    <View className="mt-1 max-w-[85%] items-end" testID="message-context">
      <Pressable onPress={() => { haptic('select'); setOpen((o) => !o) }} accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} testID="message-context-toggle"
        className={cn('flex-row items-center gap-1 rounded-md px-1.5 web:hover:bg-muted', D ? 'py-0.5' : 'min-h-9 py-1')}>
        <Icon as={ChevronRight} size={12} tone="muted-foreground" style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
        <Text className="text-meta text-muted-foreground">{open ? t('Mitgeschickten Kontext ausblenden') : t('Mitgeschickter Kontext')}</Text>
      </Pressable>
      {open && <Text selectable className="mt-1 max-h-96 w-full rounded-md border border-border bg-muted/60 p-2 font-mono" style={mono} testID="message-context-text">{text}</Text>}
    </View>
  )
}

/** Sends the message again. A command only goes away: it may have run, and must not run twice. */
function Resend({ sessionId, id, command }: { sessionId: string; id: string; command?: boolean }) {
  if (!useCan('cards.write')) return null
  return (
    <Pressable accessibilityRole="button" onPress={() => retryOutbox(sessionId, id, !command)} className="h-9 flex-row items-center gap-1 rounded-md border border-border px-3">
      <Icon as={command ? X : RotateCcw} size={12} /><Text className="text-xs">{command ? t('Verwerfen') : t('Erneut senden')}</Text>
    </Pressable>
  )
}

/** Above the message of somebody else; my own have no name. A backend from before the team names a colleague in `meta`. */
function Author({ m }: { m: ThreadMessage }) {
  const name = useOtherName(m.by) ?? (m.by ? null : m.meta?.find((x) => x.kind === 'author')?.text)
  return name ? <Text className="mb-1 text-meta text-muted-foreground" numberOfLines={1} testID="message-author">{name}</Text> : null
}

function OwnText({ text }: { text: string }) {
  return <Text selectable style={useChatText()}>{text}</Text>
}

/** One transcript entry (web: ThreadView MessageBody). */
export const MessageView = memo(function MessageView({ m, sessionId, chips, onImage }: { m: ThreadMessage; sessionId: string; chips: AgentChip[]; onImage: (uri: string, source: string) => void }) {
  if (m.role === 'tool') return <ToolChip m={m} />
  if (m.role === 'agent' && m.agent) return <AgentInline m={m} chips={chips} sessionId={sessionId} />
  if (m.role === 'event' && m.event?.source === 'system-bot') return <BotNote m={m} sessionId={sessionId} />
  if (m.role === 'event' && m.event) return <EventCard m={m} />
  const atts = m.attachments || []
  if (m.role === 'user') {
    const o = m.outbox
    const bad = o && (o.status === 'lost' || o.status === 'failed')
    const reason = o && outboxReason(o)
    const reply = m.meta?.find((x) => x.kind === 'reply')
    const origin = m.meta?.find((x) => x.kind === 'origin')
    // The handoff note of a bot label (ADR 0038): one line, the note itself went to Hermes only.
    const handoff = m.meta?.find((x) => x.kind === 'label')
    return (
      <View className="items-end">
        <Author m={m} />
        {(reply || origin) && <Text className="mb-1 text-meta text-muted-foreground" numberOfLines={1}>{reply ? `↳ ${reply.text}` : t('via {where}', { where: origin!.text })}</Text>}
        {handoff && <Text className="mb-1 text-meta text-muted-foreground" numberOfLines={1} testID="handoff-note">{t('Label {name}: an den Bot übergeben', { name: handoff.text })}</Text>}
        {m.steer && !o && <Text className="mb-1 text-meta text-muted-foreground" numberOfLines={1} testID="steer-note">{t('gesendet, während der Agent arbeitete')}</Text>}
        <View className={cn('max-w-[85%] rounded-2xl rounded-br-md border border-border/60 bg-muted px-3.5 py-2', o && !bad && 'opacity-60', bad && 'border-destructive/50')}>
          {!!m.text && <OwnText text={m.text} />}
          <Attachments atts={atts} onImage={onImage} />
          {!!m.ts && <Text className={cn('mt-1 text-right text-muted-foreground', D ? 'text-[10.5px]' : 'text-meta')}>{clock(m.ts)}</Text>}
        </View>
        {!!m.context && <ContextNote text={m.context} />}
        {o && (
          <View className="mt-1 flex-row items-center gap-2">
            {bad && <Icon as={AlertTriangle} size={12} tone="destructive" />}
            <Text className={cn('text-meta', bad ? 'text-destructive' : 'text-muted-foreground')}>{t(outboxLabel(o))}</Text>
            {(bad || (o.command && o.status === 'unknown')) && o.id && <Resend sessionId={sessionId} id={o.id} command={o.command} />}
          </View>
        )}
        {!!reason && <Text className="mt-1 max-w-[85%] text-right text-meta text-muted-foreground" testID="outbox-reason">{t(reason)}</Text>}
      </View>
    )
  }
  if (m.role === 'system') return <Text className="text-center text-xs text-muted-foreground">{m.text}</Text>
  const body = !!m.text && <Markdown chat text={m.live ? stripMediaTags(m.text) : m.text} files={m.files} />
  return (
    <View {...HOVER_MSG}>
      {m.role === 'assistant' && !m.live && m.text
        ? <ReadAloud session={sessionId} message={m.id} text={m.text}>{body}</ReadAloud>
        : body}
      <Attachments atts={atts} onImage={onImage} />
      {!!m.ts && <Text {...HOVER_TS} className={cn('mt-1 text-muted-foreground', D ? 'text-[10.5px]' : 'text-meta')}>{clock(m.ts)}</Text>}
    </View>
  )
})
