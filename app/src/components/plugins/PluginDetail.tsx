// One item of a plugin (its detail view): the sections the plugin returns, rendered with the app's own
// components. A screen on the phone (app/plugin/[id]/[item].tsx), the right pane on the desktop
// (embedded). Unknown section types show a placeholder. Buttons run the plugin's actions; an external
// action (send, delete, …) shows the backend's summary in a confirmation first and only runs after a yes.
// An item with a `chat` section (ADR 0046) is laid out around its own chat: the quick actions under the title,
// the rest as a context area that folds to one line, the chat with its composer at the bottom.
// Unsent edits (draft, ticks, feedback, typed text) survive new revisions (lib/item-edits.ts).
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { ActivityIndicator, Keyboard, Modal, Platform, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronDown, ChevronRight, ChevronsUpDown, Circle, Columns3, ExternalLink, Hand, History, Info, MessageSquare, Play, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react-native'
import { checklistHasInput, initialChecklist, type ButtonDef, type ChecklistValue, type DetailSection, type DetailView, type DraftValue, type ItemStatus, type NoticeDef, type PropertyDef, type PropertyValue } from '@shared/plugins'
import type { OutgoingMessage } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Notice } from '@/components/ui/notice'
import { SectionLabel } from '@/components/ui/section-label'
import { DIALOG, OVERLAY } from '@/components/ui/dialog'
import { Markdown } from '@/components/Markdown'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { People, TONE_BADGE, TONE_DOT, TONE_TEXT, tone } from './PluginCard'
import { openExternal } from '@/lib/desktop'
import { cachedBoard, detailPath, movePluginItem, moveTargets, runPluginAction, usePluginView } from '@/lib/plugins'
import { closePluginItem, showThread } from '@/lib/nav'
import { sendItemChat, sessionOf, useStore } from '@/lib/store'
import { forget, merge, recordChanges, resolve, type Conflict } from '@/lib/item-edits'
import { draftText, setDraft } from '@/lib/unsent'
import { Composer } from '@/components/Composer'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { ThreadPane } from '@/components/thread/ThreadPane'
import { openMenu } from '@/lib/menu'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'
import { clock, t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { shadow } from '@/lib/shadow'
import { TechnicalDetails } from './TechnicalDetails'
import { DetailModeButton } from '@/components/DetailModeButton'
import { HEADER_ICON, glyphEdge, useEdge, usePage } from '@/components/ui/page'

type Confirm = { title: string; text?: string; details?: string; /** What only people who know the parts need, folded (a bundled plugin's consentNote). */ note?: string; confirmLabel: string; external: boolean }
type Inputs = Record<string, unknown>

/** The editable values a view starts with: drafts as given, feedback fields empty, checklists ticked as the plugin says. */
const initialInputs = (view: DetailView | null): Inputs => Object.fromEntries((view?.sections || []).flatMap((s): [string, unknown][] => (
  s.type === 'draft' ? [[s.id, { ...s.value }]]
    : s.type === 'feedback' || (s.type === 'comments' && s.composer) ? [[s.id, '']]
      : s.type === 'checklist' && s.id && checklistHasInput(s) ? [[s.id, initialChecklist(s)]]
        : [])))
/** The text field a button submits (a feedback section's or a comment composer's), if any. */
const fieldOf = (view: DetailView | null, b: ButtonDef) => (view?.sections || []).find((s) => (s.type === 'feedback' && s.button.action === b.action) || (s.type === 'comments' && s.composer?.button.action === b.action))?.id

const VARIANT = { primary: 'default', secondary: 'outline', destructive: 'destructive', ghost: 'ghost' } as const

function ActionButton({ b, busy, onRun, small }: { b: ButtonDef; busy: string | null; onRun: (b: ButtonDef) => void; small?: boolean }) {
  const running = busy === b.action
  return (
    <View className="gap-1">
      <Button variant={VARIANT[b.style || 'secondary'] ?? 'outline'} size={small ? 'sm' : 'default'} disabled={b.disabled || !!busy} onPress={() => onRun(b)} accessibilityLabel={b.label} testID={`plugin-action-${b.action}`}>
        {running ? <ActivityIndicator size="small" /> : b.effect === 'external' ? <Icon as={ShieldCheck} size={small ? 14 : 16} tone={b.style === 'primary' ? 'primary-foreground' : 'foreground'} /> : null}
        <Text>{b.label}</Text>
      </Button>
      {!!b.hint && <Text className="text-xs text-muted-foreground">{b.hint}</Text>}
    </View>
  )
}

function Block({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  return (
    <View className="gap-2" testID={testID}>
      {!!title && <SectionLabel className="px-0.5">{title}</SectionLabel>}
      {children}
    </View>
  )
}

export function NoticeBox({ notice, busy, onRun }: { notice: NoticeDef; busy?: string | null; onRun?: (b: ButtonDef) => void }) {
  const tn = tone(notice.tone)
  return (
    <Notice tone={tn} icon={tn === 'danger' || tn === 'warning' ? AlertTriangle : Info} title={notice.title} testID="plugin-notice">
      {!!notice.text && <Markdown text={notice.text} />}
      {!!notice.buttons?.length && onRun && <View className="flex-row flex-wrap gap-2">{notice.buttons.map((b) => <ActionButton key={b.action} b={b} busy={busy ?? null} onRun={onRun} small />)}</View>}
    </Notice>
  )
}

function Messages({ s }: { s: Extract<DetailSection, { type: 'messages' }> }) {
  const [open, setOpen] = useState(!s.collapsed)
  const list = s.messages || []
  return (
    <Block title={s.title} testID="plugin-messages">
      <Pressable onPress={() => setOpen((o) => !o)} className="flex-row items-center gap-1.5 rounded-lg px-0.5 py-1" accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open}>
        <Icon as={open ? ChevronDown : ChevronRight} size={16} tone="muted-foreground" />
        <Text className="text-sm text-muted-foreground">{list.length === 1 ? t('1 Nachricht') : t('{n} Nachrichten', { n: list.length })}</Text>
      </Pressable>
      {open && list.map((m) => (
        <View key={m.id} className="gap-1 rounded-xl border border-border bg-card p-3">
          <View className="flex-row items-baseline gap-2">
            <Text className="flex-1 text-sm font-medium" numberOfLines={1}>{m.from}</Text>
            {!!m.date && <Text className="text-xs tabular-nums text-muted-foreground">{clock(m.date)}</Text>}
          </View>
          {!!m.to && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{t('an')} {m.to}</Text>}
          <Text selectable className={cn('text-foreground/90', D ? 'text-dense leading-5' : 'text-touch leading-6')}>{m.text}</Text>
        </View>
      ))}
    </Block>
  )
}

const DRAFT_FIELDS: Record<keyof DraftValue, string> = { to: 'An', cc: 'Cc', subject: 'Betreff', body: 'Text' }

function Draft({ s, value, onChange, busy, onRun, conflicted }: { s: Extract<DetailSection, { type: 'draft' }>; value: DraftValue; onChange: (v: DraftValue) => void; busy: string | null; onRun: (b: ButtonDef) => void; conflicted: Set<string> }) {
  const editable = s.editable !== false
  const warn = (key: keyof DraftValue) => conflicted.has(key) && 'border-warning'
  const field = (key: keyof DraftValue, label: string) => (
    <View className="flex-row items-center gap-2">
      <Text className="w-16 text-xs text-muted-foreground">{label}</Text>
      <Input className={cn('flex-1', warn(key))} value={value[key]} editable={editable} onChangeText={(v) => onChange({ ...value, [key]: v })} accessibilityLabel={label} autoCapitalize="none" testID={`plugin-draft-${key}`} />
    </View>
  )
  return (
    <Block title={s.title} testID="plugin-draft">
      <View className={cn('gap-2 rounded-xl border bg-card p-3', s.changed ? 'border-primary/40' : 'border-border')}>
        {/* Changed by the item's chat (ADR 0046): marked, with a way back to the version before. */}
        {s.changed && (
          <View className="flex-row flex-wrap items-center gap-2" testID="plugin-draft-changed">
            <Icon as={Sparkles} size={14} tone="primary" />
            <Text className="flex-1 text-xs font-medium text-primary">{s.changed.label}</Text>
            {s.changed.undo && <ActionButton b={s.changed.undo} busy={busy} onRun={onRun} small />}
          </View>
        )}
        {field('to', t('An'))}
        {field('cc', 'Cc')}
        {field('subject', t('Betreff'))}
        <Input multiline value={value.body} editable={editable} onChangeText={(v) => onChange({ ...value, body: v })} accessibilityLabel={t('Text')} className={cn('py-2', D ? 'min-h-[180px]' : 'min-h-[220px]', warn('body'))} style={{ textAlignVertical: 'top' }} testID="plugin-draft-body" />
      </View>
    </Block>
  )
}

const STATUS: Record<ItemStatus, { icon: typeof Circle; tone: 'muted' | 'success' | 'danger' | 'warning'; label: string }> = {
  open: { icon: Circle, tone: 'muted', label: 'Offen' },
  done: { icon: CheckCircle2, tone: 'success', label: 'Erledigt' },
  failed: { icon: AlertTriangle, tone: 'danger', label: 'Fehlgeschlagen' },
  needs_you: { icon: Hand, tone: 'warning', label: 'Braucht dich' },
}
/** What became of an item (the item chat's report, ADR 0046): a small badge, its note under it. */
function StatusBadge({ status, note }: { status: ItemStatus; note?: string }) {
  const st = STATUS[status] || STATUS.open
  return (
    <View className="gap-0.5" testID={`plugin-item-status-${status}`}>
      <View className={cn('flex-row items-center gap-1 self-start rounded-md border px-1.5 py-0.5', TONE_BADGE[st.tone])}>
        <Icon as={st.icon} size={12} tone={st.tone === 'muted' ? 'muted-foreground' : st.tone === 'danger' ? 'destructive' : st.tone} />
        <Text className={cn('text-xs font-medium', TONE_TEXT[st.tone])}>{t(st.label)}</Text>
      </View>
      {!!note && <Text className="text-xs text-muted-foreground">{note}</Text>}
    </View>
  )
}

type PropertiesSection = Extract<DetailSection, { type: 'properties' }>
type Pick = (b: ButtonDef, extra: Record<string, unknown>) => void

/** The value a pick sends: the option for a single value; for `multiple` every picked value with this one toggled. */
export function pickValue(it: PropertyDef, option: string): PropertyValue {
  if (!it.multiple) return { key: it.key, value: option }
  const now = new Set(it.selected || [])
  if (now.has(option)) now.delete(option)
  else now.add(option)
  return { key: it.key, value: [...now] }
}

/** Properties of an item; a row with options opens a picker (a menu on the desktop, a sheet on touch) and runs its action at once. */
function Properties({ s, busy, onPick }: { s: PropertiesSection; busy: string | null; onPick: Pick }) {
  const [open, setOpen] = useState<PropertyDef | null>(null)
  const refs = useRef<Record<string, ComponentRef<typeof View> | null>>({})
  const pick = (it: PropertyDef, option: string) => {
    setOpen(null)
    if (!it.action) return
    haptic('select')
    onPick({ action: it.action, label: it.label, effect: 'internal' }, { [s.id]: pickValue(it, option) })
  }
  const choose = (it: PropertyDef) => {
    if (!D) { setOpen(it); return }
    refs.current[it.key]?.measureInWindow((x, y, w, h) => openMenu(
      (it.options || []).map((o) => ({ id: o.value, text: o.label, checked: (it.selected || []).includes(o.value) })),
      { x, y: y + h, align: 'left', width: Math.max(w, 200) },
      (id) => pick(it, id),
    ))
  }
  return (
    <Block title={s.title} testID="plugin-properties">
      <View className="rounded-xl border border-border bg-card">
        {(s.items || []).map((it, i) => {
          const pickable = !!it.action && !!it.options?.length && !it.disabled
          const running = busy === it.action
          return (
            <View key={it.key} ref={(r) => { refs.current[it.key] = r }} collapsable={false} className={cn(i > 0 && 'border-t border-border')}>
              <Pressable
                onPress={pickable ? () => choose(it) : undefined} disabled={!pickable || !!busy}
                className={cn('flex-row items-center gap-3 px-3', D ? 'min-h-9 py-1.5' : 'min-h-12 py-2', pickable && 'active:bg-accent web:hover:bg-accent/50')}
                accessibilityRole={pickable ? 'button' : undefined} accessibilityLabel={`${it.label}: ${it.value}`} testID={`plugin-prop-${it.key}`}
              >
                <Text className={cn('w-28 text-muted-foreground', D ? 'text-xs' : 'text-sm')}>{it.label}</Text>
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  {it.tone && <View className={cn('h-2 w-2 rounded-full', TONE_DOT[tone(it.tone)])} />}
                  <Text selectable={!pickable} className={cn('flex-1', D ? 'text-sm' : 'text-touch')} numberOfLines={2}>{it.value}</Text>
                </View>
                {running ? <ActivityIndicator size="small" /> : pickable ? <Icon as={ChevronsUpDown} size={14} tone="muted-foreground" /> : null}
              </Pressable>
            </View>
          )
        })}
      </View>
      <BottomSheet open={!!open} onClose={() => setOpen(null)}>
        {open && (
          <>
            <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{open.label}</Text>
            <ScrollView className="max-h-96">
              {(open.options || []).map((o) => (
                <Pressable accessibilityRole="button" key={o.value} onPress={() => pick(open, o.value)} className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent" testID={`plugin-option-${o.value}`}>
                  {o.tone ? <View className={cn('h-2.5 w-2.5 rounded-full', TONE_DOT[tone(o.tone)])} /> : <View className="w-2.5" />}
                  <Text className="flex-1 text-touch">{o.label}</Text>
                  {(open.selected || []).includes(o.value) && <Icon as={Check} size={18} tone="primary" />}
                </Pressable>
              ))}
            </ScrollView>
          </>
        )}
      </BottomSheet>
    </Block>
  )
}

/** A comment thread (plain text, oldest first) and a composer: its text goes into the button's action under the section's id. */
function Comments({ s, value, onChange, busy, onRun }: { s: Extract<DetailSection, { type: 'comments' }>; value: string; onChange: (v: string) => void; busy: string | null; onRun: (b: ButtonDef) => void }) {
  const list = s.comments || []
  return (
    <Block title={s.title} testID="plugin-comments">
      {list.length === 0 && !!s.empty && <Text className="px-0.5 text-sm text-muted-foreground">{s.empty}</Text>}
      {list.map((c) => (
        <View key={c.id} className={cn('gap-1 rounded-xl border p-3', c.mine ? 'border-primary/20 bg-primary/5' : 'border-border bg-card')} testID="plugin-comment">
          <View className="flex-row items-center gap-2">
            <People people={[{ name: c.author }]} small />
            <Text className="flex-1 text-sm font-medium" numberOfLines={1}>{c.author}</Text>
            {!!c.date && <Text className="text-xs tabular-nums text-muted-foreground">{clock(c.date)}</Text>}
          </View>
          <Text selectable className={cn('text-foreground/90', D ? 'text-dense leading-5' : 'text-touch leading-6')}>{c.text}</Text>
        </View>
      ))}
      {s.composer && (
        <View className="gap-2">
          <Input multiline value={value} onChangeText={onChange} placeholder={s.composer.placeholder} className={cn('py-2', D ? 'min-h-[56px]' : 'min-h-[72px]')} style={{ textAlignVertical: 'top' }} accessibilityLabel={s.composer.placeholder || s.composer.button.label} testID="plugin-comment-input" />
          <View className="flex-row"><ActionButton b={{ ...s.composer.button, disabled: s.composer.button.disabled || !value.trim() }} busy={busy} onRun={onRun} small={D} /></View>
        </View>
      )}
    </Block>
  )
}

/** Links that open outside the app (only http(s); anything else is not shown). */
function Links({ s }: { s: Extract<DetailSection, { type: 'links' }> }) {
  const links = (s.links || []).filter((l) => /^https?:\/\//i.test(l.url))
  if (!links.length) return null
  return (
    <Block title={s.title} testID="plugin-links">
      <View className="flex-row flex-wrap gap-2">
        {links.map((l) => (
          <Button key={l.url} variant="outline" size="sm" onPress={() => openExternal(l.url)} accessibilityRole="link" accessibilityLabel={l.label} {...({ dataSet: { tip: l.url } } as object)}>
            <Icon as={ExternalLink} size={14} tone="foreground" />
            <Text>{l.label}</Text>
          </Button>
        ))}
      </View>
    </Block>
  )
}

type ChecklistSection = Extract<DetailSection, { type: 'checklist' }>

/** One item to tick: the checkbox with the title (the whole row toggles), and its own feedback, folded until opened. */
function ChecklistItem({ s, it, value, onChange, busy, onRun, first }: { s: ChecklistSection; it: ChecklistSection['items'][number]; value: { checked: boolean; feedback: string }; onChange: (v: { checked: boolean; feedback: string }) => void; busy: string | null; onRun: (b: ButtonDef) => void; first: boolean }) {
  const [open, setOpen] = useState(!!value.feedback)
  const label = s.itemFeedback?.label || t('Feedback')
  const toggle = () => onChange({ ...value, checked: !value.checked })
  return (
    <View className={cn('gap-2', D ? 'px-3 py-2.5' : 'px-3 py-3', !first && 'border-t border-border')} testID="plugin-checklist-item">
      <View className="flex-row items-start gap-3">
        {s.selectable
          ? <Checkbox checked={value.checked} onCheckedChange={toggle} accessibilityLabel={it.title} testID={`plugin-check-${it.id}`} className="mt-0.5" />
          : <Icon as={Circle} size={16} tone="muted-foreground" style={{ marginTop: 2 }} />}
        <Pressable className="min-w-0 flex-1 gap-0.5" onPress={s.selectable ? toggle : undefined} disabled={!s.selectable} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" tabIndex={-1 as 0}>
          <Text className={cn('font-medium', D ? 'text-sm' : 'text-touch', !value.checked && 'text-muted-foreground line-through')}>{it.title}</Text>
          {!!it.text && <Text className={cn('text-muted-foreground', D ? 'text-sm' : 'text-touch leading-5')}>{it.text}</Text>}
        </Pressable>
        {it.status && <StatusBadge status={it.status} note={it.statusNote} />}
      </View>
      {(s.itemFeedback || it.button) && (
        <View className={cn('gap-2', D ? 'pl-7' : 'pl-[34px]')}>
          {s.itemFeedback && (open ? (
            <Input multiline autoFocus={!value.feedback} value={value.feedback} onChangeText={(v) => onChange({ ...value, feedback: v })} placeholder={s.itemFeedback.placeholder} accessibilityLabel={`${label}: ${it.title}`} className={cn('py-2', D ? 'min-h-[56px]' : 'min-h-[72px]')} style={{ textAlignVertical: 'top' }} testID={`plugin-feedback-${it.id}`} />
          ) : (
            <Pressable onPress={() => setOpen(true)} className={cn('flex-row items-center gap-1.5 self-start rounded-md', D ? 'py-0.5' : 'min-h-11 py-2 pr-2')} accessibilityRole="button" accessibilityLabel={`${label}: ${it.title}`} testID={`plugin-feedback-open-${it.id}`}>
              <Icon as={MessageSquare} size={D ? 13 : 16} tone="muted-foreground" />
              <Text className={cn('text-muted-foreground', D ? 'text-xs' : 'text-sm')}>{label}</Text>
            </Pressable>
          ))}
          {it.button && <View className="flex-row"><ActionButton b={it.button} busy={busy} onRun={onRun} small /></View>}
        </View>
      )}
    </View>
  )
}

/** A checklist with inputs: items to tick with their own feedback, a note for the whole list, its buttons (one card). */
function Checklist({ s, value, onChange, busy, onRun }: { s: ChecklistSection; value: ChecklistValue; onChange: (v: ChecklistValue) => void; busy: string | null; onRun: (b: ButtonDef) => void }) {
  const items = s.items || []
  const ticked = items.filter((it) => value.items[it.id]?.checked !== false).length
  const noteLabel = s.note?.label || t('Feedback')
  return (
    <Block title={s.title} testID="plugin-checklist">
      <View className="rounded-xl border border-border bg-card">
        {items.map((it, i) => (
          <ChecklistItem key={it.id} s={s} it={it} first={i === 0} busy={busy} onRun={onRun}
            value={value.items[it.id] || { checked: true, feedback: '' }}
            onChange={(v) => onChange({ ...value, items: { ...value.items, [it.id]: v } })} />
        ))}
        {(s.note || !!s.buttons?.length) && (
          <View className={cn('gap-3 p-3', items.length > 0 && 'border-t border-border')}>
            {s.note && (
              <View className="gap-1.5">
                <Text className="text-xs font-medium text-muted-foreground">{noteLabel}</Text>
                <Input multiline value={value.note} onChangeText={(v) => onChange({ ...value, note: v })} placeholder={s.note.placeholder} accessibilityLabel={noteLabel} className={cn('py-2', D ? 'min-h-[56px]' : 'min-h-[72px]')} style={{ textAlignVertical: 'top' }} testID="plugin-checklist-note" />
              </View>
            )}
            {!!s.buttons?.length && (
              <View className={cn('gap-2', D ? 'flex-row flex-wrap items-center' : '')}>
                {s.buttons.map((b) => <ActionButton key={b.action} b={b} busy={busy} onRun={onRun} />)}
                {s.selectable && items.length > 0 && <Text className="text-xs text-muted-foreground" testID="plugin-checklist-count">{t('{n} von {m} ausgewählt', { n: ticked, m: items.length })}</Text>}
              </View>
            )}
          </View>
        )}
      </View>
    </Block>
  )
}

function Section({ s, inputs, setInput, busy, onRun, onPick, conflicts = [] }: { s: DetailSection; inputs: Inputs; setInput: (id: string, v: unknown) => void; busy: string | null; onRun: (b: ButtonDef) => void; onPick: Pick; conflicts?: Conflict[] }) {
  switch (s.type) {
    // The item's own chat is laid out by the detail itself (ItemChatLayout).
    case 'chat':
      return null
    case 'properties':
      return <Properties s={s} busy={busy} onPick={onPick} />
    case 'comments':
      return <Comments s={s} value={String(inputs[s.id] ?? '')} onChange={(v) => setInput(s.id, v)} busy={busy} onRun={onRun} />
    case 'links':
      return <Links s={s} />
    case 'markdown':
      return <Block title={s.title}><Markdown text={String(s.text || '')} /></Block>
    case 'facts':
      return (
        <Block title={s.title}>
          <View className="gap-1.5 rounded-xl border border-border bg-card p-3">
            {(s.items || []).map((f, i) => (
              <View key={`${f.label}-${i}`} className="flex-row gap-3">
                <Text className="w-28 text-xs text-muted-foreground">{f.label}</Text>
                <Text selectable className="flex-1 text-sm">{f.value}</Text>
              </View>
            ))}
          </View>
        </Block>
      )
    case 'messages':
      return <Messages s={s} />
    case 'checklist':
      if (s.id && checklistHasInput(s)) return <Checklist s={s} value={(inputs[s.id] as ChecklistValue) || initialChecklist(s)} onChange={(v) => setInput(s.id!, v)} busy={busy} onRun={onRun} />
      return (
        <Block title={s.title} testID="plugin-checklist">
          {(s.items || []).map((it) => (
            <View key={it.id} className="flex-row items-start gap-2.5 rounded-xl border border-border bg-card p-3">
              <Icon as={Circle} size={16} tone="muted-foreground" style={{ marginTop: 2 }} />
              <View className="min-w-0 flex-1 gap-1">
                <Text className="text-sm font-medium">{it.title}</Text>
                {!!it.text && <Text className="text-sm text-muted-foreground">{it.text}</Text>}
                {it.button && <View className="mt-1 flex-row"><ActionButton b={it.button} busy={busy} onRun={onRun} small /></View>}
              </View>
            </View>
          ))}
        </Block>
      )
    case 'draft':
      return <Draft s={s} value={(inputs[s.id] as DraftValue) || s.value} onChange={(v) => setInput(s.id, v)} busy={busy} onRun={onRun} conflicted={new Set(conflicts.filter((c) => c.path[0] === s.id).map((c) => c.path[1]))} />
    case 'feedback':
      return (
        <Block title={s.title} testID="plugin-feedback">
          <Input multiline value={String(inputs[s.id] ?? '')} onChangeText={(v) => setInput(s.id, v)} placeholder={s.placeholder} className="min-h-[72px] py-2" style={{ textAlignVertical: 'top' }} accessibilityLabel={s.title || s.button.label} />
          <View className="flex-row"><ActionButton b={{ ...s.button, disabled: s.button.disabled || (!s.optional && !String(inputs[s.id] ?? '').trim()) }} busy={busy} onRun={onRun} /></View>
        </Block>
      )
    case 'buttons':
      return <View className="flex-row flex-wrap gap-2">{(s.buttons || []).map((b) => <ActionButton key={b.action} b={b} busy={busy} onRun={onRun} />)}</View>
    case 'status': {
      const icon = s.state === 'error' ? AlertTriangle : s.state === 'success' ? CheckCircle2 : Info
      return (
        <View className={cn('flex-row items-center gap-2 rounded-xl border p-3', s.state === 'error' ? TONE_BADGE.danger : s.state === 'success' ? TONE_BADGE.success : TONE_BADGE.default)} testID="plugin-status">
          {s.state === 'loading' ? <ActivityIndicator size="small" /> : <Icon as={icon} size={16} tone="muted-foreground" />}
          <Text className={cn('flex-1 text-sm', s.state === 'error' ? TONE_TEXT.danger : s.state === 'success' ? TONE_TEXT.success : 'text-foreground/90')}>{s.text}</Text>
        </View>
      )
    }
    case 'notice':
      return <NoticeBox notice={s.notice} busy={busy} onRun={onRun} />
    default:
      return (
        <View className="rounded-xl border border-dashed border-border p-3" testID="plugin-unknown-section">
          <Text className="text-xs text-muted-foreground">{t('Dieser Abschnitt braucht eine neuere Version der App.')}</Text>
        </View>
      )
  }
}

/** The confirmation before an action; for external ones it shows the backend's summary of what will happen. */
export function ConfirmDialog({ c, onDone }: { c: Confirm | null; onDone: (yes: boolean) => void }) {
  return (
    <Modal transparent visible={!!c} animationType="fade" onRequestClose={() => onDone(false)}>
      <View className="flex-1 items-center justify-center p-4">
        <Pressable className={OVERLAY} onPress={() => onDone(false)} accessibilityRole="none" />
        {c && (
          <View className={cn(DIALOG, 'w-[520px] max-w-full gap-3 p-4')} style={shadow('lg')} testID="plugin-confirm" accessibilityRole="alert">
            <View className="flex-row items-center gap-2">
              {c.external && <Icon as={ShieldCheck} size={18} tone="primary" />}
              <Text className="flex-1 text-base font-semibold">{c.title}</Text>
            </View>
            {!!c.text && <Text className="text-sm">{c.text}</Text>}
            {!!c.details && (
              <ScrollView className="max-h-60 rounded-lg border border-border bg-muted/40 p-2.5">
                <Text selectable className="text-dense leading-5 text-foreground/90">{c.details}</Text>
              </ScrollView>
            )}
            {!!c.note && (
              <TechnicalDetails testID="plugin-confirm-details">
                <ScrollView className="max-h-40"><Text selectable className="text-xs text-muted-foreground" testID="plugin-confirm-note">{c.note}</Text></ScrollView>
              </TechnicalDetails>
            )}
            {c.external && <Text className="text-xs text-muted-foreground">{t('Wird genau so ausgeführt. Die Freigabe gilt einmal, 5 Minuten lang und nur für diesen Stand; ändert sich etwas, fragt die App erneut.')}</Text>}
            <View className="flex-row justify-end gap-2 pt-1">
              <Button variant="outline" onPress={() => onDone(false)} testID="plugin-confirm-cancel"><Text>{t('Abbrechen')}</Text></Button>
              <Button onPress={() => onDone(true)} testID="plugin-confirm-ok"><Text>{c.confirmLabel}</Text></Button>
            </View>
          </View>
        )}
      </View>
    </Modal>
  )
}

type ChatSection = Extract<DetailSection, { type: 'chat' }>

/** Whether the context area of an item is open, as the user last chose it (per item, while the app runs). */
const contextChoice = new Map<string, boolean>()

/** True while the soft keyboard is up (native only; the web shrinks the viewport by itself). */
function useKeyboardUp() {
  const [up, setUp] = useState(false)
  useEffect(() => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return
    const ios = Platform.OS === 'ios'
    const subs = [Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setUp(true)), Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setUp(false))]
    return () => subs.forEach((x) => x.remove())
  }, [])
  return up
}

/** What a conflict is about, in words: the section's field or item. */
function conflictLabel(view: DetailView, path: string[]) {
  const sec = view.sections.find((x) => 'id' in x && x.id === path[0])
  if (sec?.type === 'draft') return `${sec.title || t('Entwurf')} · ${t(DRAFT_FIELDS[path[1] as keyof DraftValue] || path[1])}`
  if (sec?.type === 'checklist') {
    const it = sec.items.find((x) => x.id === path[2])
    if (it) return `${it.title} · ${path[3] === 'feedback' ? t('Feedback') : t('Haken')}`
    return sec.title || t('Feedback')
  }
  return (sec && 'title' in sec && sec.title) || path[0]
}

/** The server changed a field while it was being edited here: the user decides, nothing is overwritten silently. */
function Conflicts({ view, list, onResolve }: { view: DetailView; list: Conflict[]; onResolve: (c: Conflict, pick: 'mine' | 'theirs') => void }) {
  if (!list.length) return null
  return (
    <Notice tone="warning" icon={AlertTriangle} title={t('Geändert, während du bearbeitet hast')} testID="item-conflicts">
      <Text className="text-sm">{t('Deine Fassung steht noch da. Willst du die neue übernehmen?')}</Text>
      {list.map((c) => (
        <View key={c.path.join('/')} className="flex-row flex-wrap items-center gap-2" testID="item-conflict">
          <Text className="flex-1 text-sm font-medium">{conflictLabel(view, c.path)}</Text>
          <Button size="sm" variant="outline" onPress={() => onResolve(c, 'theirs')} testID="item-conflict-theirs"><Text>{t('Neue übernehmen')}</Text></Button>
          <Button size="sm" variant="ghost" onPress={() => onResolve(c, 'mine')} testID="item-conflict-mine"><Text>{t('Meine behalten')}</Text></Button>
        </View>
      ))}
    </Notice>
  )
}

export function PluginDetail({ plugin, item, embedded = false }: { plugin: string; item: string; embedded?: boolean }) {
  const insets = useSafeAreaInsets()
  // A screen of its own on touch: the header's glyphs and the content on the page edge (numbers, see PHONE_EDGE).
  const own = !embedded && !D
  const edge = useEdge(own)
  const { pad } = usePage()
  const icon = own ? HEADER_ICON : undefined
  const info = useStore((s) => s.plugins.find((p) => p.id === plugin))
  const { view, error, loading, reload, setView } = usePluginView<DetailView>(plugin, detailPath(plugin, item))
  // Unsent edits per item (lib/item-edits): a new revision, another item and back, a collapse keep them.
  const ekey = `${plugin}:${item}`
  const [inputs, setInputs] = useState<Inputs>(() => merge(ekey, initialInputs(view)).inputs)
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<(Confirm & { resolve: (yes: boolean) => void }) | null>(null)
  const [sheet, setSheet] = useState(false)
  const moveButton = useRef<ComponentRef<typeof View>>(null)
  const apply = (v: DetailView | null) => { const m = merge(ekey, initialInputs(v)); setInputs(m.inputs); setConflicts(m.conflicts) }
  useEffect(() => { apply(view) }, [view?.id, view?.revision, ekey])
  const setInput = (id: string, v: unknown) => {
    recordChanges(ekey, { [id]: inputs[id] }, { [id]: v }, { [id]: initialInputs(view)[id] })
    setInputs((x) => ({ ...x, [id]: v }))
  }
  const onResolve = (c: Conflict, pick: 'mine' | 'theirs') => { resolve(ekey, c.path, pick, c.theirs); apply(view) }

  const firstTab = info?.tabs[0]?.tab || plugin
  const targets = moveTargets(cachedBoard(plugin, firstTab), view?.column)
  const confirm = (c: Confirm) => new Promise<boolean>((resolve) => setDialog({ ...c, resolve }))
  const run = async (b: ButtonDef, extra?: Record<string, unknown>) => {
    setBusy(b.action)
    const r = await runPluginAction({ plugin, item }, b, extra ? { ...inputs, ...extra } : inputs, confirm)
    setBusy(null)
    if (!r) return
    const sent = fieldOf(view, b)
    if (sent) forget(ekey, [sent])
    if (r.view) { setView(r.view as DetailView); apply(r.view as DetailView) } else { if (sent) setInputs((prev) => ({ ...prev, [sent]: '' })); reload() }
    if (r.chat?.sessionId) showThread(r.chat.sessionId)
  }
  const move = async (to: string) => { haptic('select'); setSheet(false); if (await movePluginItem(plugin, item, to)) reload() }
  const moveMenu = () => {
    if (!embedded) { setSheet(true); return }
    moveButton.current?.measureInWindow((x, y, w, h) => openMenu(targets.map((c) => ({ id: c.id, text: `${t('Verschieben nach')} ${c.label}` })), { x: x + w, y: y + h, align: 'right' }, move))
  }
  const chat = view?.sections.find((x): x is ChatSection => x.type === 'chat') || null
  const quick = chat ? view?.sections.find((x): x is Extract<DetailSection, { type: 'buttons' }> => x.type === 'buttons' && !!x.quick) : undefined

  const columnRow = view?.column && (() => {
    const col = cachedBoard(plugin, firstTab)?.columns.find((c) => c.id === view.column)
    return col ? (
      <View className="flex-row items-center gap-2">
        <View className={cn('h-2 w-2 rounded-full', TONE_DOT[tone(col.tone)])} />
        <Text className="text-xs font-medium text-muted-foreground">{col.label}</Text>
      </View>
    ) : null
  })()
  const sectionsOf = (list: DetailSection[], after?: (s: DetailSection) => ReactNode) => list.map((s, i) => (
    <View key={('id' in s && s.id) || `${s.type}-${i}`} className="gap-3">
      <Section s={s} inputs={inputs} setInput={setInput} busy={busy} onRun={(b) => run(b)} onPick={run} conflicts={conflicts} />
      {after?.(s)}
    </View>
  ))

  return (
    <View className="flex-1 bg-background" testID="plugin-detail" {...({ dataSet: chat ? { itemChat: chat.sessionId ? 'open' : 'empty' } : {} } as object)}>
      <View className={cn('border-b border-border', !embedded && 'pb-1')} style={embedded ? undefined : { paddingTop: insets.top + 2 }}>
        <View className={cn('flex-row gap-1', embedded ? 'items-start px-2 py-2' : own ? 'items-center' : 'items-center px-1')} style={own ? { paddingHorizontal: glyphEdge(pad) } : undefined}>
          {!embedded && <Button variant="ghost" size="icon" style={icon} onPress={closePluginItem} accessibilityLabel={t('Zurück')}><Icon as={ArrowLeft} /></Button>}
          <View className={cn('min-w-0 flex-1', embedded ? 'gap-0.5 pl-2 pt-1' : 'gap-0')}>
            <Text className={cn('font-semibold', embedded ? 'text-touch leading-5' : 'text-title')} numberOfLines={2} selectable>{view?.title || info?.name || plugin}</Text>
            {!!view?.subtitle && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{view.subtitle}</Text>}
          </View>
          <Button variant="ghost" size={embedded ? 'icon-sm' : 'icon'} style={icon} onPress={reload} accessibilityLabel={t('Neu laden')}><Icon as={RefreshCw} size={embedded ? 16 : 20} /></Button>
          {targets.length > 0 && (
            <View ref={moveButton} collapsable={false}>
              <Button variant="ghost" size={embedded ? 'icon-sm' : 'icon'} style={icon} onPress={moveMenu} accessibilityLabel={t('Verschieben nach')}><Icon as={Columns3} size={embedded ? 16 : 20} /></Button>
            </View>
          )}
          {embedded && <DetailModeButton />}
          {embedded && <Button variant="ghost" size="icon-sm" onPress={closePluginItem} accessibilityLabel={t('Schließen')} {...({ dataSet: { tip: `${t('Schließen')}  Esc` } } as object)}><Icon as={X} size={16} /></Button>}
        </View>
        {/* The item's quick actions (ADR 0046): under the title, reachable however the context area is folded. */}
        {!!quick?.buttons.length && (
          <View className={cn('flex-row flex-wrap gap-2', embedded ? 'px-4 pb-2.5' : own ? 'pb-2 pt-1' : 'px-3 pb-2 pt-1')} style={edge} testID="item-quick">
            {quick.buttons.map((b) => <ActionButton key={b.action} b={b} busy={busy} onRun={(x) => run(x)} small />)}
          </View>
        )}
      </View>
      {!view ? (
        <View className="flex-1 items-center justify-center gap-3 p-6">
          {loading ? <ActivityIndicator /> : (
            <>
              <Icon as={AlertTriangle} size={28} tone="muted-foreground" />
              <Text className="text-center text-sm text-muted-foreground">{error || t('Nicht gefunden')}</Text>
              <Button variant="outline" onPress={reload}><Text>{t('Erneut versuchen')}</Text></Button>
            </>
          )}
        </View>
      ) : chat ? (
        <ItemChatLayout
          plugin={plugin} item={item} view={view} chat={chat} embedded={embedded} inputs={inputs} busy={busy} reload={reload}
          head={<>{columnRow}{!!error && <Text className="text-xs text-destructive">{error}</Text>}<Conflicts view={view} list={conflicts} onResolve={onResolve} /></>}
          sections={(after) => sectionsOf(view.sections.filter((x) => x !== quick && x.type !== 'chat'), after)}
        />
      ) : (
        <ScrollView contentContainerClassName={cn('gap-5', own ? 'py-4' : 'p-4')} contentContainerStyle={{ ...edge, paddingBottom: (embedded ? 0 : insets.bottom) + 32 }} keyboardShouldPersistTaps="handled">
          {columnRow}
          {!!error && <Text className="text-xs text-destructive">{error}</Text>}
          <Conflicts view={view} list={conflicts} onResolve={onResolve} />
          {sectionsOf(view.sections)}
        </ScrollView>
      )}
      <BottomSheet open={sheet} onClose={() => setSheet(false)}>
        <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('Verschieben nach')}</Text>
        {targets.map((c) => (
          <Pressable accessibilityRole="button" key={c.id} onPress={() => move(c.id)} className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent">
            <View className={cn('h-2.5 w-2.5 rounded-full', TONE_DOT[tone(c.tone)])} />
            <Text className="flex-1 text-touch">{c.label}</Text>
          </Pressable>
        ))}
      </BottomSheet>
      <ConfirmDialog c={dialog} onDone={(yes) => { dialog?.resolve(yes); setDialog(null) }} />
    </View>
  )
}

/**
 * An item with its own chat (ADR 0046): the context area (status, facts, summary, actions with Go, draft, the
 * original messages) folds to one line; the chat below keeps the composer at the bottom. Before the first message
 * the chat is empty with a hint, and the composer sends the first message (which opens the hidden session).
 */
function ItemChatLayout({ plugin, item, view, chat, embedded, inputs, busy, reload, head, sections }: {
  plugin: string; item: string; view: DetailView; chat: ChatSection; embedded: boolean; inputs: Inputs; busy: string | null; reload: () => void
  head: ReactNode; sections: (after: (s: DetailSection) => ReactNode) => ReactNode
}) {
  const insets = useSafeAreaInsets()
  const own = !embedded && !D
  const edge = useEdge(own)
  const x = own ? '' : 'px-4'
  const ckey = `item:${plugin}:${item}`
  const sid = chat.sessionId || null
  const running = useStore((s) => (sid ? !!sessionOf(s, sid)?.running : false))
  const [open, setOpenState] = useState(() => contextChoice.get(ckey) ?? !sid)
  const setOpen = (v: boolean) => { contextChoice.set(ckey, v); setOpenState(v) }
  // Go or the first message folds the context away, unless the user chose to keep it open.
  const fold = () => { if (contextChoice.get(ckey) !== true) setOpenState(false) }
  const keyboard = useKeyboardUp()
  const shown = open && !keyboard
  const [height, setHeight] = useState(0)
  const [nonce, setNonce] = useState(0)
  const [going, setGoing] = useState(false)

  const send = async (msg: OutgoingMessage, go = false) => {
    // The first message opens the thread, whose composer replaces this one: it must start empty, not with the sent
    // text. The thread can mount before the request returns, so the draft is cleared first and put back if it fails.
    const first = !sid
    const before = first ? draftText(ckey) : undefined
    if (first) setDraft(ckey, '')
    const r = await sendItemChat(plugin, item, { ...msg, ...(go ? { go: true } : {}), input: inputs })
    if (!r) { if (first && before) setDraft(ckey, before); return false }
    if (go || first) fold()
    if (first) setNonce((n) => n + 1)
    reload()
  }
  const runGo = async () => {
    haptic('success')
    setGoing(true)
    // What is in the composer goes along with Go.
    const text = (draftText(ckey) || '').trim()
    const ok = await send({ text, images: [], audio: null }, true)
    setGoing(false)
    if (ok === false) return
    setDraft(ckey, '')
    setNonce((n) => n + 1)
  }
  const go = chat.go
  const goButton = go && (
    <View className="gap-1" testID="item-go-row">
      <View className="flex-row items-center gap-2">
        <Button onPress={runGo} disabled={going || running || !!busy} accessibilityLabel={go.label} testID="item-go">
          {going ? <ActivityIndicator size="small" /> : <Icon as={Play} size={16} tone="primary-foreground" />}
          <Text>{go.label}</Text>
        </Button>
        {running && <Text className="text-xs text-muted-foreground">{t('Ace arbeitet …')}</Text>}
      </View>
      {!!go.hint && <Text className="text-xs text-muted-foreground">{go.hint}</Text>}
    </View>
  )
  const previous = chat.previous && (
    <Pressable onPress={() => showThread(chat.previous!.sessionId)} accessibilityRole="link" testID="item-chat-previous"
      style={edge} className={cn('flex-row items-center gap-1.5 self-start rounded-md web:hover:bg-muted', x, D ? 'py-1' : 'min-h-11 py-2')}>
      <Icon as={History} size={13} tone="muted-foreground" />
      <Text className="text-xs text-muted-foreground">{chat.previous.label}</Text>
    </Pressable>
  )
  const summary = chat.summary || view.title
  // The context area never squeezes the chat: with a chat it takes at most half the height and scrolls.
  const limit = sid ? { maxHeight: Math.max(160, Math.round(height * 0.5)) } : undefined
  return (
    <View className="min-h-0 flex-1" onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <Pressable onPress={() => { haptic('select'); setOpen(!open) }} accessibilityRole="button" accessibilityState={{ expanded: shown }} aria-expanded={shown} accessibilityLabel={shown ? t('Details einklappen') : t('Details ausklappen')} testID="item-context-toggle"
        style={edge} className={cn('flex-row items-center gap-2 border-b border-border web:hover:bg-muted/50', x, D ? 'py-2' : 'min-h-11 py-2.5')}>
        <Icon as={shown ? ChevronDown : ChevronRight} size={16} tone="muted-foreground" />
        <Text className={cn('flex-1 text-muted-foreground', D ? 'text-xs' : 'text-sm')} numberOfLines={1} testID="item-context-summary">{summary}</Text>
      </Pressable>
      {shown && (
        <ScrollView style={limit} className={cn(!sid ? 'flex-1' : 'shrink-0 border-b-2 border-border')} contentContainerClassName={cn('gap-5', own ? 'py-4' : 'p-4')} contentContainerStyle={edge} keyboardShouldPersistTaps="handled" testID="item-context">
          {head}
          {sections((s) => ('id' in s && s.id && go?.after === s.id ? goButton : null))}
          {!!go && !view.sections.some((s) => 'id' in s && s.id === go.after) && goButton}
        </ScrollView>
      )}
      {!shown && !!go && !sid && <View className={cn('border-b border-border py-2', x)} style={edge}>{goButton}</View>}
      {sid ? (
        <View className="min-h-0 flex-1 overflow-hidden">
          <ThreadPane sessionId={sid} embedded={embedded} bare onSend={(m) => send(m)} composerKey={ckey} composerNonce={nonce} placeholder={chat.placeholder} composerFooter={previous} />
        </View>
      ) : (
        <View className={cn(!shown && 'flex-1', 'border-t border-border')} testID="item-chat-empty">
          <View className={cn(x, shown ? 'pt-2' : 'flex-1 items-center justify-center')} style={edge}>
            <Text className={cn('text-muted-foreground', D ? 'text-xs' : 'text-sm', !shown && 'text-center')} testID="item-chat-hint">{chat.hint || t('Schreib Ace zu diesem Eintrag.')}</Text>
          </View>
          {previous}
          <KeyboardAvoider enabled={!embedded} restInset={embedded ? 0 : insets.bottom}>
            <Composer key={`${ckey}:${nonce}`} draftKey={ckey} onSend={(m) => send(m)} placeholder={chat.placeholder} />
          </KeyboardAvoider>
        </View>
      )}
    </View>
  )
}
