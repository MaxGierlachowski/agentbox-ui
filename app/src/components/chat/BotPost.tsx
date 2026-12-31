// A post of the system bot in the Chat tab (ADR 0032, 0037), shown under its name (default "Ace"): its avatar, its
// short message (long ones collapsed, "Mehr anzeigen" opens the full text and the details), what it did (each
// action, undone ones struck out), the card it is about, and its buttons: 1-3 concrete actions whose labels say
// what happens, "Eigene Antwort" (its thread), "Später" (asked again in 3 h) and "Nein" (dropped; similar events
// muted). Once answered, the answer shows instead of the buttons; a post withdrawn because it was resolved says
// why and can be restored.
import { useState } from 'react'
import { View, Pressable } from 'react-native'
import { AlarmClock, ArrowRight, Check, CornerDownRight, LayoutGrid, MessageSquare, RotateCcw, ThumbsDown, ThumbsUp, Undo2, X } from 'lucide-react-native'
import { COLUMNS, type BotAction, type BotChoice, type QuickChat } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { botPostChoice, rateBotPost } from '@/lib/store'
import { showTab, showThread } from '@/lib/nav'
import { relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { useChatText } from '@/lib/chat-size'

const columnLabel = (c?: string) => COLUMNS.find((x) => x.id === c)?.label || c || ''

/** The bot's tile: the first letter of its name on the info tint (the user's tile is muted, Hermes' primary). */
export function BotAvatar({ name, size }: { name: string; size: number }) {
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center rounded-md border border-info/30 bg-info/10" testID="bot-avatar">
      <Text className={cn('font-bold text-info-foreground', size >= 28 ? 'text-sm' : 'text-meta')}>{(name.trim()[0] || 'A').toUpperCase()}</Text>
    </View>
  )
}

/** One action in words: "Moved to Done", "Archived", … */
export function actionText(a: Pick<BotAction, 'kind' | 'column' | 'title'>) {
  switch (a.kind) {
    case 'move': return t('Nach {column} verschoben', { column: columnLabel(a.column) })
    case 'start': return t('Gestartet')
    case 'archive': return t('Archiviert')
    case 'unarchive': return t('Wiederhergestellt')
    case 'snooze': return t('Gesnoozt')
    case 'unsnooze': return t('Aufgeweckt')
    case 'send': return t('In den Thread geschrieben')
    case 'interrupt': return t('Gestoppt')
    case 'draft': return t('Entwurf angelegt')
    case 'create': return t('Karte angelegt und gestartet')
    case 'chat': return t('Chat gestartet')
    case 'hermes': return a.title?.startsWith('agentbox.') ? t('Agentbox geändert') : t('Agent-Einstellungen geändert')
  }
}

/** Where a long post is cut in the feed (the whole text opens with "Mehr anzeigen"). */
export const BOT_PREVIEW_CHARS = 280
const BOT_PREVIEW_LINES = 4
/** The feed's lines stand further apart on touch screens. */
export const FEED_LEADING = D ? 1.4 : 1.6

/** The post's text: short ones whole; long ones (or with details) collapsed with "Mehr anzeigen". */
export function BotMessage({ item }: { item: QuickChat }) {
  const [open, setOpen] = useState(false)
  const chat = useChatText({ leading: FEED_LEADING })
  const small = useChatText({ leading: FEED_LEADING, smaller: D ? 2 : 1 })
  const text = item.message.text || ''
  const details = item.bot?.details || ''
  const long = text.length > BOT_PREVIEW_CHARS || text.split('\n').length > BOT_PREVIEW_LINES || !!details
  return (
    <View className="gap-1" testID={`bot-message-${item.id}`}>
      <Text selectable={D} style={chat} numberOfLines={long && !open ? BOT_PREVIEW_LINES : undefined} testID={`bot-text-${item.id}`}>{text}</Text>
      {open && !!details && <Text selectable={D} className="text-muted-foreground" style={small} testID={`bot-details-${item.id}`}>{details}</Text>}
      {!!item.bot?.heldAt && <Text className="text-label text-muted-foreground" testID={`bot-held-${item.id}`}>{t('Wegen des Tagesbudgets zurückgehalten seit {when}', { when: relTime(item.bot.heldAt / 1000) })}</Text>}
      {long && (
        <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" className="self-start" testID={`bot-more-${item.id}`}>
          <Text className="text-label font-medium text-primary">{open ? t('Weniger anzeigen') : t('Mehr anzeigen')}</Text>
        </Pressable>
      )}
    </View>
  )
}

/** The answer of an answered post, in words. */
function stateText(item: QuickChat) {
  const bot = item.bot!
  if (bot.choices?.[0]?.do === 'answer') {
    if (bot.state === 'yes') return t('Beantwortet{a}', { a: bot.done ? `: ${bot.done.label}` : '' })
    if (bot.state === 'no') return t('Verworfen')
  }
  switch (bot.state) {
    case 'replied': return t('Beantwortet')
    case 'undone': return t('Rückgängig gemacht')
    case 'yes': return t('Erledigt: {what}', { what: bot.done?.label || bot.choices?.[0]?.label || '' })
    case 'no': return t('Verworfen – ähnliches meldet {name} nicht mehr', { name: bot.name })
    case 'withdrawn': return t('Von selbst zurückgezogen: {why}', { why: t(WITHDRAWN[bot.withdrawn?.reason || ''] || bot.withdrawn?.reason || '') })
    default: return ''
  }
}
/** Why a post was withdrawn (server/server.mjs botResolved). */
const WITHDRAWN: Record<string, string> = {
  'the user wrote in the card': 'du hast in der Karte geantwortet',
  'the agent goes on': 'der Agent macht weiter',
  'the card is done': 'die Karte ist erledigt',
  'the card was archived': 'die Karte ist archiviert',
}

/** Under the message: what it did, the card, the action buttons or the answer. */
export function BotPostBody({ item }: { item: QuickChat }) {
  const bot = item.bot!
  const [busy, setBusy] = useState<string | null>(null)
  const undoable = bot.actions.some((a) => a.undoable && !a.undone)
  const open = !bot.state || bot.state === 'later'
  const choices: BotChoice[] = bot.choices || []
  const asks = bot.involve === 'ask' || bot.involve === 'propose' || choices.length > 0
  const hours = Math.round((bot.laterMinutes || 180) / 60)
  const openCard = () => { if (!bot.cardId) return; showTab('board'); showThread(bot.cardId) }
  const press = (key: string, f: () => Promise<unknown>) => { setBusy(key); f().finally(() => setBusy(null)) }
  return (
    <View className="gap-2" testID={`bot-post-${item.id}`}>
      <View className="flex-row items-center gap-1" testID={`bot-reaction-${item.id}`}>
        {/* The rating (feedback only; a swipe on the post does the same): large targets, 44 px at least. */}
        {(['up', 'down'] as const).map((v) => (
          <Pressable key={v} onPress={() => press(v, () => rateBotPost(item.id, v))} disabled={!!busy} accessibilityRole="button"
            accessibilityLabel={v === 'up' ? t('Gut, mehr davon') : t('Seltener so etwas')} aria-selected={bot.reaction === v}
            className={cn('min-h-11 min-w-11 items-center justify-center rounded-lg web:hover:bg-muted', bot.reaction === v && 'bg-muted')} testID={`bot-${v}-${item.id}`}>
            <Icon as={v === 'up' ? ThumbsUp : ThumbsDown} size={20} tone={bot.reaction === v ? (v === 'up' ? 'primary' : 'destructive') : 'muted-foreground'} />
          </Pressable>
        ))}
      </View>
      {bot.actions.length > 0 && (
        <View className="gap-0.5">
          {bot.actions.map((a) => (
            <View key={a.id} className="flex-row items-center gap-1.5">
              <Icon as={a.undone ? Undo2 : Check} size={12} tone="muted-foreground" />
              <Text className={cn('text-label text-muted-foreground', a.undone && 'line-through')}>{actionText(a)}</Text>
            </View>
          ))}
        </View>
      )}
      {!!bot.cardId && (
        <Pressable onPress={openCard} accessibilityRole="link" accessibilityLabel={t('Karte öffnen')} testID={`bot-card-${item.id}`}
          className={cn('flex-row items-center gap-1.5 self-start rounded-md border border-border bg-card px-2 web:hover:bg-muted', D ? 'py-1' : 'min-h-9 py-1.5')}>
          <Icon as={LayoutGrid} size={13} tone="muted-foreground" />
          <Text className="max-w-64 text-label font-medium" numberOfLines={1}>{bot.cardTitle || t('Karte')}</Text>
          <Icon as={ArrowRight} size={12} tone="muted-foreground" />
        </Pressable>
      )}
      {open && choices.length > 0 && (
        <View className={cn('gap-2', D ? 'flex-row flex-wrap' : 'items-stretch')} testID={`bot-choices-${item.id}`}>
          {choices.map((c, i) => (
            <Button key={c.id} size="sm" variant={i === 0 ? 'default' : 'outline'} disabled={!!busy} className={cn(!D && 'justify-start')}
              onPress={() => press(c.id, () => botPostChoice(item.id, 'act', c.id))} testID={`bot-act-${item.id}-${c.id}`}>
              <Icon as={CornerDownRight} size={14} tone={i === 0 ? 'primary-foreground' : undefined} /><Text numberOfLines={2}>{c.label}</Text>
            </Button>
          ))}
        </View>
      )}
      {open && (undoable || asks) && (
        <View className="gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            {undoable && (
              <Button variant="outline" size="sm" disabled={!!busy} onPress={() => press('undo', () => botPostChoice(item.id, 'undo'))} testID={`bot-undo-${item.id}`}>
                <Icon as={Undo2} size={14} /><Text>{t('Rückgängig')}</Text>
              </Button>
            )}
            {asks && (
              <Button variant="outline" size="sm" onPress={() => showThread(item.id)} testID={`bot-reply-${item.id}`}>
                <Icon as={MessageSquare} size={14} /><Text>{t('Eigene Antwort')}</Text>
              </Button>
            )}
            {asks && !item.snoozedUntil && (
              <Button variant="ghost" size="sm" disabled={!!busy} onPress={() => press('later', () => botPostChoice(item.id, 'later'))} testID={`bot-later-${item.id}`}>
                <Icon as={AlarmClock} size={14} tone="muted-foreground" /><Text>{t('Später')}</Text>
              </Button>
            )}
            {asks && (!bot.opensChat || choices[0]?.do === 'answer') && (
              <Button variant="ghost" size="sm" disabled={!!busy} onPress={() => press('no', () => botPostChoice(item.id, 'no'))} testID={`bot-no-${item.id}`}>
                <Icon as={X} size={14} tone="muted-foreground" /><Text>{t('Nein')}</Text>
              </Button>
            )}
          </View>
          {asks && !bot.opensChat && (
            <Text className="text-xs text-muted-foreground" testID={`bot-hints-${item.id}`}>
              {t('Eigene Antwort = du schreibst {name} im Thread · Später = in {h} h nochmal · Nein = verwerfen und daraus lernen', { name: bot.name, h: hours })}
            </Text>
          )}
        </View>
      )}
      {!open && (
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-label text-muted-foreground" testID={`bot-state-${item.id}`}>{stateText(item)}</Text>
          {bot.state === 'withdrawn' && (
            <Button variant="ghost" size="sm" onPress={() => press('restore', () => botPostChoice(item.id, 'restore'))} testID={`bot-restore-${item.id}`}>
              <Icon as={RotateCcw} size={14} tone="muted-foreground" /><Text>{t('Wiederherstellen')}</Text>
            </Button>
          )}
        </View>
      )}
    </View>
  )
}
