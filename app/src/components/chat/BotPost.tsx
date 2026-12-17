// A post of the system bot in the Chat tab (ADR 0032), shown under its name (default "Mat"): its avatar, what
// it did (each action, undone ones struck out), the card it is about (a tap opens it on the board) and its
// buttons: undo on a report, the proposal / keep / later on a question. Once answered, the answer shows
// instead of the buttons. A reply in its thread continues it as a regular Chat-tab session.
import { View, Pressable } from 'react-native'
import { AlarmClock, ArrowRight, Check, LayoutGrid, Undo2, X } from 'lucide-react-native'
import { COLUMNS, type BotAction, type BotProposal, type QuickChat } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { botPostChoice } from '@/lib/store'
import { showTab, showThread } from '@/lib/nav'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'

const columnLabel = (c?: string) => COLUMNS.find((x) => x.id === c)?.label || c || ''

/** The bot's tile: the first letter of its name on the info tint (the user's tile is muted, Hermes' primary). */
export function BotAvatar({ name, size }: { name: string; size: number }) {
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center rounded-md border border-info/30 bg-info/10" testID="bot-avatar">
      <Text className={cn('font-bold text-info-foreground', size >= 28 ? 'text-sm' : 'text-meta')}>{(name.trim()[0] || 'M').toUpperCase()}</Text>
    </View>
  )
}

/** One action in words: "Moved to Done", "Archived", … */
export function actionText(a: Pick<BotAction, 'kind' | 'column'>) {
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
  }
}

const proposalLabel = (p: BotProposal) => (p.action === 'move' ? t('Auf {column}', { column: columnLabel(p.column) }) : p.action === 'archive' ? t('Archivieren') : t('Snoozen'))

/** Under the message: what it did, the card, the buttons or the answer. */
export function BotPostBody({ item }: { item: QuickChat }) {
  const bot = item.bot!
  const undoable = bot.actions.some((a) => a.undoable && !a.undone)
  const open = !bot.state
  const openCard = () => { if (!bot.cardId) return; showTab('board'); showThread(bot.cardId) }
  return (
    <View className="gap-2" testID={`bot-post-${item.id}`}>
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
      {open && (undoable || bot.proposal || bot.involve === 'ask') && (
        <View className="flex-row flex-wrap items-center gap-2">
          {undoable && (
            <Button variant="outline" size="sm" onPress={() => botPostChoice(item.id, 'undo')} testID={`bot-undo-${item.id}`}>
              <Icon as={Undo2} size={14} /><Text>{t('Rückgängig')}</Text>
            </Button>
          )}
          {!!bot.proposal && (
            <Button size="sm" onPress={() => botPostChoice(item.id, 'yes')} testID={`bot-yes-${item.id}`}>
              <Icon as={Check} size={14} tone="primary-foreground" /><Text>{proposalLabel(bot.proposal)}</Text>
            </Button>
          )}
          {bot.involve === 'ask' && (
            <Button variant="outline" size="sm" onPress={() => botPostChoice(item.id, 'no')} testID={`bot-no-${item.id}`}>
              <Icon as={X} size={14} /><Text>{bot.proposal ? t('Behalten') : t('Nein')}</Text>
            </Button>
          )}
          {bot.involve === 'ask' && !item.snoozedUntil && (
            <Button variant="ghost" size="sm" onPress={() => botPostChoice(item.id, 'later')} testID={`bot-later-${item.id}`}>
              <Icon as={AlarmClock} size={14} tone="muted-foreground" /><Text>{t('Später')}</Text>
            </Button>
          )}
        </View>
      )}
      {!open && (
        <Text className="text-label text-muted-foreground" testID={`bot-state-${item.id}`}>
          {bot.state === 'undone' ? t('Rückgängig gemacht') : bot.state === 'yes' ? t('Erledigt: {what}', { what: bot.proposal ? proposalLabel(bot.proposal) : '' }) : t('Behalten')}
        </Text>
      )}
    </View>
  )
}
