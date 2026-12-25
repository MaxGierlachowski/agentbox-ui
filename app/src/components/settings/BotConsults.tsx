// Settings → Ace: his questions to hidden helpers in the log (ADR 0043) and the picker of his default project.
import { useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Check, ChevronDown, ChevronRight, FolderKanban } from 'lucide-react-native'
import { DEFAULT_PROJECT, type BotAction, type BotConsult } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Badge } from '@/components/ui/badge'
import { BottomSheet, SheetItem, SheetTitle } from '@/components/ui/bottom-sheet'
import { Markdown } from '@/components/Markdown'
import { actionText } from '@/components/chat/BotPost'
import { useStore } from '@/lib/store'
import { openMenu } from '@/lib/menu'
import { lang, relTime, t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'

const STATUS: Record<BotConsult['status'], { text: string; tone: 'muted' | 'info' | 'success' | 'warning' | 'danger' }> = {
  starting: { text: 'Läuft', tone: 'info' },
  running: { text: 'Läuft', tone: 'info' },
  waiting: { text: 'Wartet auf dich', tone: 'warning' },
  answered: { text: 'Beantwortet', tone: 'success' },
  empty: { text: 'Ohne Antwort', tone: 'warning' },
  timeout: { text: 'Zeit abgelaufen', tone: 'warning' },
  error: { text: 'Fehler', tone: 'danger' },
  refused: { text: 'Nicht gestellt', tone: 'danger' },
  'approval-open': { text: 'Freigabe blieb offen', tone: 'warning' },
}
const REQUEST: Record<string, string> = { open: 'wartet auf dich', allowed: 'erlaubt', denied: 'abgelehnt', expired: 'nicht beantwortet', elsewhere: 'woanders beantwortet' }

const NUM = new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-GB')
const COST = new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-GB', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })
/** "42 s", "3 min 5 s". */
export function durationText(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View className="gap-1">
      <Text className="text-xs font-medium text-muted-foreground">{label}</Text>
      {typeof children === 'string' ? <Text selectable className={cn(D ? 'text-dense' : 'text-sm')}>{children}</Text> : children}
    </View>
  )
}

/** One question of Ace in his log: whom, what, how it ended; a tap shows the answer and what he did with it. */
export function ConsultRow({ c, name, outcomeText }: { c: BotConsult; name: string; outcomeText: (o: string) => string }) {
  const [open, setOpen] = useState(false)
  const s = STATUS[c.status] || { text: c.status, tone: 'muted' as const }
  const meta = [
    c.followUp ? t('Nachfrage') : '',
    c.durationMs != null ? t('Dauer {time}', { time: durationText(c.durationMs) }) : '',
    c.project && c.project !== 'Default' ? t('Projekt {name}', { name: c.project }) : '',
    relTime(c.at / 1000),
  ].filter(Boolean).join(' · ')
  return (
    <View testID={`bot-consult-${c.id}`}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} accessibilityLabel={t('Frage an {name}: {question}', { name: c.recipient, question: c.question })}
        className={cn('flex-row items-center gap-3 web:hover:bg-muted/40', D ? 'min-h-12 px-4 py-2.5' : 'min-h-14 px-4 py-3')} testID={`bot-consult-open-${c.id}`}>
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Icon as={ChevronRight} size={14} tone="muted-foreground" style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
            <Text className={cn('min-w-0 flex-1 font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{t('Frage an {name}', { name: c.recipient })}</Text>
          </View>
          <Text className="text-xs text-foreground/90" numberOfLines={open ? undefined : 2} testID={`bot-consult-question-${c.id}`}>{c.question}</Text>
          <Text className="text-xs text-muted-foreground">{meta}</Text>
        </View>
        <Badge variant={s.tone} size="sm"><Text>{t(s.text)}</Text></Badge>
      </Pressable>
      {open && (
        <View className="mx-4 mb-3 gap-3 rounded-md border border-border bg-muted/40 p-3" testID={`bot-consult-detail-${c.id}`}>
          <Detail label={t('Antwort')}>{c.answer ? <Markdown text={c.answer} /> : c.error || (c.durationMs == null ? t('Noch keine') : t('Keine'))}</Detail>
          {!!c.answer && !!c.error && <Detail label={t('Hinweis')}>{c.error}</Detail>}
          {c.questions.length > 0 && <Detail label={t('Konnte der Helfer nicht klären')}>{c.questions.join('\n')}</Detail>}
          {c.requests.length > 0 && <Detail label={t('Freigaben')}>{c.requests.map((r) => `${r.text} (${t(REQUEST[r.state] || r.state)})`).join('\n')}</Detail>}
          {!!c.outcome && (
            <Detail label={t('Was {name} daraufhin tat', { name })}>
              {[[outcomeText(c.outcome.outcome), c.outcome.text].filter(Boolean).join(': '), ...c.outcome.actions.map((a) => `${actionText(a as Pick<BotAction, 'kind' | 'column' | 'title'>)}${a.title ? ` · ${a.title}` : ''}`)].join('\n')}
            </Detail>
          )}
          {!!c.usage && (
            <Text className="text-xs tabular-nums text-muted-foreground" testID={`bot-consult-usage-${c.id}`}>
              {[t('{in} Token rein, {out} raus', { in: NUM.format(c.usage.input), out: NUM.format(c.usage.output) }), c.usage.costUsd ? COST.format(c.usage.costUsd) : ''].filter(Boolean).join(' · ')}
            </Text>
          )}
        </View>
      )}
    </View>
  )
}

/** The project of what Ace creates without naming one; `missing`: the chosen one is archived or deleted. */
export function BotProjectPicker({ value, missing, onChange }: { value: string; missing: boolean; onChange: (id: string) => void }) {
  const places = useStore((s) => s.places)
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [sheet, setSheet] = useState(false)
  const { height } = useWindowDimensions()
  if (!places) return null
  const list = places.projects.map((p) => ({ ...p, name: p.id === DEFAULT_PROJECT ? t('Standard') : p.name }))
  const current = missing ? null : list.find((p) => p.id === value)
  const pick = (id: string) => { setSheet(false); if (id !== value) onChange(id) }
  const open = () => {
    if (!D) { setSheet(true); return }
    ref.current?.measureInWindow((x, y, w, h) => openMenu(list.map((p) => ({ id: p.id, text: p.name, checked: p.id === current?.id, ...(p.folder ? { hint: p.folder } : {}) })), { x: x + w, y: y + h + 4, align: 'right', width: 280 }, pick))
  }
  return (
    <View ref={ref} collapsable={false}>
      <Button variant="outline" size="sm" onPress={open} accessibilityRole="combobox" aria-expanded={sheet} accessibilityLabel={t('Projekt')} className="max-w-60 justify-between" testID="bot-project">
        <Text className="shrink" numberOfLines={1}>{current?.name || t('Bitte wählen')}</Text>
        <Icon as={ChevronDown} size={14} tone="muted-foreground" />
      </Button>
      {!D && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)} testID="bot-project-sheet">
          <SheetTitle>{t('Projekt')}</SheetTitle>
          <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
            {list.map((p) => <SheetItem key={p.id} icon={p.id === current?.id ? Check : FolderKanban} label={p.name} hint={p.folder || undefined} selected={p.id === current?.id} onPress={() => pick(p.id)} testID={`bot-project-${p.id}`} />)}
          </ScrollView>
        </BottomSheet>
      )}
    </View>
  )
}
