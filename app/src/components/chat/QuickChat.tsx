// The Chat tab (ADR 0022): one channel with Hermes, like Slack with Hermes connected. Every message starts
// its own Hermes session; the line under it opens its thread (the split pane on the desktop, a screen on
// the phone), which is the regular thread pane. These chats never become board cards. An entry can be
// archived (ADR 0026: hover action on the desktop, long press on a phone, the thread's header): it leaves the
// feed, the filter in the toolbar shows archived ones again (dimmed, with "Restore"); the session stays.
// It can be snoozed too (ADR 0027, the board's picks): out of the feed until its time or new activity, the
// filter "Snoozed" shows it with its time; back, it sits at the feed's newest end, marked until opened.
import { memo, useCallback, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, View } from 'react-native'
import { AlarmClock, AlarmClockOff, Archive, ArchiveRestore, MessagesSquare, User } from 'lucide-react-native'
import type { QuickChat as Item } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/ui/empty'
import { MEASURE, ROW_BLEED, ROW_X, TabBar, usePage } from '@/components/ui/page'
import { Composer, COMPOSER_PAD_X } from '@/components/Composer'
import { Attachments } from '@/components/MessageView'
import { Lightbox } from '@/components/Lightbox'
import { ThreadList, type ThreadListHandle } from '@/components/thread/ThreadList'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { archiveQuick, loadMoreQuick, sendQuick, unsnooze, useStore } from '@/lib/store'
import { SnoozeBadge, SnoozedFilter, snoozeFrom } from '@/components/snooze/Snooze'
import { ArchivedFilter, openItemActions } from '@/components/archive/Archive'
import { BoxBar, BoxSwitch } from '@/components/boxes/BoxSwitch'
import { BoxChat } from '@/components/boxes/BoxChat'
import { useBox, useBoxes } from '@/lib/box-questions'
import { BotAvatar, BotMessage, BotPostBody, FEED_LEADING } from './BotPost'
import { SuggestionPost } from './SuggestionPost'
import { justSwiped, SwipeRate } from './SwipeRate'
import { haptic } from '@/lib/haptics'
import { showThread } from '@/lib/nav'
import { useCan, useCardRights, useSeveralPeople } from '@/lib/me'
import { useOtherName, usePerson } from '@/lib/people'
import { PersonAvatar } from '@/components/people/PersonAvatar'
import { Watching } from '@/components/people/Watching'
import { cn } from '@/lib/utils'
import { shadow } from '@/lib/shadow'
import { dayLabel, hm, relTime, t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { useChatText } from '@/lib/chat-size'

type Row = { key: string; kind: 'msg'; item: Item } | { key: string; kind: 'day'; ts: number }

/** Where an entry sits in the feed: the time it came back from a snooze (Gmail: on top again), else its message's. */
const feedTs = (x: Item) => x.returnedAt || x.message.ts || x.createdAt

/** Ace's tile (an "A") or the user's; `size` in px. */
export function ChatAvatar({ who, size }: { who: 'hermes' | 'user'; size: number }) {
  const box = { width: size, height: size }
  return who === 'hermes'
    ? <View style={box} className="items-center justify-center rounded-md bg-primary"><Text className={cn('font-bold text-primary-foreground', size >= 28 ? 'text-sm' : 'text-meta')}>A</Text></View>
    : <View style={box} className="items-center justify-center rounded-md border border-border bg-muted"><Icon as={User} size={Math.round(size * 0.55)} tone="muted-foreground" /></View>
}

/** Under a message: "3 Antworten · Letzte Antwort 5 min", or what Hermes is doing while there is no reply yet. */
function ThreadLine({ item }: { item: Item }) {
  const o = item.message.outbox
  const failed = o && (o.status === 'failed' || o.status === 'lost')
  const asking = !!item.pending?.length
  const status = failed ? t('nicht zugestellt')
    : o?.status === 'sending' ? t('wird gesendet …')
      : asking ? t('Ace wartet auf dich')
        : item.running ? (item.bot ? t('{name} antwortet …', { name: item.bot.name }) : item.replies ? t('Ace schreibt …') : t('Ace antwortet …')) : ''
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      {item.replies > 0 && (
        <>
          <View className="flex-row gap-0.5">{item.participants.map((w) => (w === 'bot' ? <BotAvatar key={w} name={item.bot?.name || 'Ace'} size={20} /> : <ChatAvatar key={w} who={w} size={20} />))}</View>
          <Text className="text-label font-semibold text-primary">{item.replies === 1 ? t('1 Antwort') : t('{n} Antworten', { n: item.replies })}</Text>
          {!!item.lastReplyAt && <Text className="text-label text-muted-foreground">{t('Letzte Antwort {when}', { when: relTime(item.lastReplyAt) })}</Text>}
        </>
      )}
      {!!status && (
        <View className="flex-row items-center gap-1.5">
          {item.running && !asking && !failed && <Spinner />}
          {asking && <View className="h-2 w-2 rounded-full bg-warning" />}
          <Text className={cn('text-label', failed ? 'text-destructive' : asking ? 'text-warning-foreground' : 'text-muted-foreground')}>{status}</Text>
        </View>
      )}
    </View>
  )
}

const FeedRow = memo(function FeedRow({ item, open, onImage }: { item: Item; open: boolean; onImage: (uri: string, source: string) => void }) {
  const { change } = useCardRights(item)
  const by = item.message.by ?? item.createdBy
  const author = usePerson(useSeveralPeople() ? by : null)
  const other = useOtherName(by)
  const local = item.id.startsWith('local:')
  const archived = !!item.archivedAt
  const snoozed = !!item.snoozedUntil
  const snoozeButton = useRef<ComponentRef<typeof View>>(null)
  // Desktop: the board's picks as a menu under the clock (ADR 0027).
  const snoozeMenu = () => snoozeButton.current?.measureInWindow((x, y, w, h) => snoozeFrom(item, { x: x + w, y: y + h, align: 'right' }))
  const ts = item.message.ts || item.createdAt
  const chat = useChatText({ leading: FEED_LEADING })
  const body = (
    <Pressable
      testID={`quick-${item.id}`}
      disabled={local}
      onPress={() => { if (!justSwiped()) showThread(item.id) }}
      onLongPress={D ? undefined : () => { haptic(); openItemActions({ ...item, label: item.title || item.message.text }) }}
      accessibilityRole="button"
      {...({ dataSet: { hkRow: '' } } as object)}
      style={ROW_X}
      className={cn('w-full flex-row gap-3 rounded-lg border border-transparent py-2 web:transition-colors', D && 'px-2', open ? 'border-border bg-muted' : 'web:hover:bg-muted/50 active:bg-muted', local && 'opacity-70', (archived || snoozed) && !open && 'opacity-60')}
    >
      {/* Desktop: the row's actions on hover or focus (CSS in PlatformShell.web.tsx; always while archived or snoozed: the way back). */}
      {D && !local && change && (
        <View {...({ dataSet: { hkRowAction: archived || snoozed ? 'on' : '' } } as object)} className="absolute right-2 top-1.5 z-10 flex-row rounded-md border border-border bg-popover" style={shadow('sm')}>
          {snoozed && (
            <Button variant="ghost" size="sm" onPress={() => unsnooze(item.id)} testID={`unsnooze-${item.id}`} accessibilityLabel={t('Aufwecken')}>
              <Icon as={AlarmClockOff} size={14} tone="muted-foreground" />
              <Text>{t('Aufwecken')}</Text>
            </Button>
          )}
          <View ref={snoozeButton} collapsable={false}>
            <Button variant="ghost" size="sm" onPress={snoozeMenu} testID={`snooze-${item.id}`} accessibilityLabel={snoozed ? t('Neu planen') : t('Snoozen')}>
              <Icon as={AlarmClock} size={14} tone="muted-foreground" />
              <Text>{snoozed ? t('Neu planen') : t('Snoozen')}</Text>
            </Button>
          </View>
          <Button variant="ghost" size="sm" onPress={() => archiveQuick(item.id, !archived)} testID={archived ? `restore-${item.id}` : `archive-${item.id}`} accessibilityLabel={archived ? t('Wiederherstellen') : t('Archivieren')}>
            <Icon as={archived ? ArchiveRestore : Archive} size={14} tone="muted-foreground" />
            <Text>{archived ? t('Wiederherstellen') : t('Archivieren')}</Text>
          </Button>
        </View>
      )}
      {item.bot ? <BotAvatar name={item.bot.name} size={D ? 36 : 32} /> : author ? <PersonAvatar person={author} size={D ? 36 : 32} label="" /> : <ChatAvatar who="user" size={D ? 36 : 32} />}
      <View className="min-w-0 flex-1 gap-1" style={{ maxWidth: MEASURE }}>
        <View className="flex-row items-baseline gap-2">
          <Text className="text-sm font-semibold">{item.bot ? item.bot.name : other ?? t('Du')}</Text>
          {/* The system bot (ADR 0032): marked as such, a question stands out from a report. */}
          {!!item.bot && <Badge variant={(item.bot.involve === 'ask' || item.bot.involve === 'propose') && !item.bot.state ? 'info' : 'muted'} size="sm" testID={`bot-badge-${item.id}`}><Text>{item.bot.involve === 'ask' ? t('Frage') : item.bot.involve === 'propose' ? t('Vorschlag') : item.bot.involve === 'release' ? t('Release') : t('System-Bot')}</Text></Badge>}
          {/* Back from a snooze it sits under another day: then with its own day. */}
          <Text className="text-meta tabular-nums text-muted-foreground">{item.returnedAt && dayOf(item.returnedAt) !== dayOf(ts) ? `${dayLabel(ts)}, ${hm(ts)}` : hm(ts)}</Text>
          <SnoozeBadge s={item} testID={snoozed ? `snoozed-${item.id}` : `returned-${item.id}`} />
          {archived && <Badge variant="muted" size="sm" testID={`archived-${item.id}`}><Icon as={Archive} size={11} tone="muted-foreground" /><Text>{t('Archiviert')}</Text></Badge>}
          {/* Phone: the way back right on the dimmed row (the desktop has it on the right edge). */}
          {archived && !D && change && (
            <Button variant="ghost" size="sm" className="-my-3 ml-auto" onPress={() => archiveQuick(item.id, false)} testID={`restore-${item.id}`}>
              <Icon as={ArchiveRestore} size={16} tone="muted-foreground" /><Text className="text-dense">{t('Wiederherstellen')}</Text>
            </Button>
          )}
          {snoozed && !D && change && (
            <Button variant="ghost" size="sm" className="-my-3 ml-auto" onPress={() => unsnooze(item.id)} testID={`unsnooze-${item.id}`}>
              <Icon as={AlarmClockOff} size={16} tone="muted-foreground" /><Text className="text-dense">{t('Aufwecken')}</Text>
            </Button>
          )}
        </View>
        {/* A post of the bot is never cut silently: collapsed, with "Mehr anzeigen" (0.12.0). */}
        {!!item.message.text && (item.bot ? <BotMessage item={item} /> : <Text selectable={D} style={chat} numberOfLines={12}>{item.message.text}</Text>)}
        {item.message.attachments.length > 0 && <Attachments atts={item.message.attachments} onImage={onImage} />}
        {!!item.bot && (item.bot.suggestion ? <SuggestionPost item={item} /> : <BotPostBody item={item} />)}
        <ThreadLine item={item} />
      </View>
    </Pressable>
  )
  // A post of the system bot: a swipe rates it (👍 right, 👎 left). A suggestion has its own answers.
  return item.bot && !item.bot.suggestion && !local ? <SwipeRate id={item.id}>{body}</SwipeRate> : body
})

function DayDivider({ ts }: { ts: number }) {
  return (
    <View className="flex-row items-center gap-3 py-1" style={{ marginHorizontal: ROW_BLEED }}>
      <View className="h-px flex-1 bg-border" />
      <Text className="rounded-full border border-border bg-background px-2.5 py-0.5 text-meta font-medium text-muted-foreground">{dayLabel(ts)}</Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  )
}

const dayOf = (ts: number) => new Date(ts * 1000).toDateString()

function QuickChatRoot() {
  const create = useCan('cards.create')
  const quick = useStore((s) => s.quick)
  const showArchived = useStore((s) => s.showArchived)
  const showSnoozed = useStore((s) => s.showQuickSnoozed)
  const archivedCount = useMemo(() => Object.values(quick.items).filter((x) => x.archivedAt).length, [quick.items])
  const snoozedCount = useMemo(() => Object.values(quick.items).filter((x) => x.snoozedUntil).length, [quick.items])
  const openId = useStore((s) => s.openId)
  const box = useBox(useBoxes((s) => s.shown))
  const { pad, size } = usePage()
  const [lightbox, setLightbox] = useState<{ uri: string; source: string } | null>(null)
  const list = useRef<ThreadListHandle>(null)
  const onImage = useCallback((uri: string, source: string) => setLightbox({ uri, source }), [])

  // Oldest at the top like a channel; ThreadList wants the newest row first (it sits right above the composer).
  const rows = useMemo<Row[]>(() => {
    const list = Object.values(quick.items).filter((x) => (showArchived || !x.archivedAt) && (showSnoozed || !x.snoozedUntil)).sort((a, b) => feedTs(a) - feedTs(b))
    const out: Row[] = []
    let day = ''
    for (const item of list) {
      const ts = feedTs(item)
      if (dayOf(ts) !== day) { day = dayOf(ts); out.push({ key: `day:${day}`, kind: 'day', ts }) }
      out.push({ key: item.id, kind: 'msg', item })
    }
    return out.reverse()
  }, [quick.items, showArchived, showSnoozed])

  const older = quick.nextCursor
    ? <View className="items-center py-2"><Button variant="ghost" size="sm" disabled={quick.loadingMore} onPress={loadMoreQuick} testID="quick-older">{quick.loadingMore ? <Spinner /> : null}<Text>{t('Ältere Nachrichten laden')}</Text></Button></View>
    : undefined

  return (
    <View className="flex-1 bg-background" testID="quick-chat">
      <TabBar className="flex-row items-center">
        <Icon as={MessagesSquare} size={16} tone="muted-foreground" />
        <Text className="text-dense font-semibold">{t('Chat')}</Text>
        <BoxSwitch />
        {box ? <BoxBar box={box} /> : <>
          {quick.profile && <Badge variant="muted" size="sm" testID="quick-profile" {...(D ? ({ dataSet: { tip: t('Profil dieses Backends') } } as object) : {})}><Text>{quick.profile.label}</Text></Badge>}
          {size !== 'compact' && <Text className="ml-1 shrink text-xs text-muted-foreground" numberOfLines={1}>{t('Jede Nachricht startet eine eigene Session mit eigenem Thread. Nicht auf dem Board.')}</Text>}
          <View className="flex-1" />
          {(size !== 'compact' || snoozedCount > 0 || showSnoozed) && <SnoozedFilter chat count={snoozedCount} compact={size === 'compact'} />}
          {(size !== 'compact' || archivedCount > 0 || showArchived) && <ArchivedFilter chat count={archivedCount} />}
        </>}
      </TabBar>
      {/* Under the header and the toolbar, inside a tab: RN's KeyboardAvoidingView padded too little here (the
          composer stayed under the keyboard); KeyboardAvoider measures itself in the window. */}
      {box ? <BoxChat key={box.id} box={box} /> : <KeyboardAvoider className="flex-1" enabled={!D} onShow={() => list.current?.scrollToNewest()}>
        <View className="min-h-0 flex-1">
          {quick.loaded && !rows.length && snoozedCount > 0 && !showSnoozed ? (
            <EmptyState icon={AlarmClock} title={t('Alles geplant')} text={t('Geplante Nachrichten zeigt der Filter „Geplant“ oben.')} testID="quick-all-snoozed" />
          ) : quick.loaded && !rows.length && archivedCount > 0 ? (
            <EmptyState icon={Archive} title={t('Alles archiviert')} text={t('Archivierte Nachrichten zeigt der Filter „Archiviert“ oben.')} testID="quick-all-archived" />
          ) : quick.loaded && !rows.length ? (
            <EmptyState icon={MessagesSquare} title={t('Noch keine Nachrichten')} text={t('Eine kurze Frage an Ace, ohne Karte: Jede Nachricht startet eine eigene Session, die Antwort kommt im Thread darunter.')} testID="quick-empty" />
          ) : (
            <ThreadList
              ref={list}
              rows={rows}
              padX={pad - ROW_BLEED}
              renderRow={(r) => r.kind === 'day' ? <DayDivider ts={r.ts} /> : <FeedRow item={r.item} open={openId === r.item.id} onImage={onImage} />}
              footer={older}
            />
          )}
        </View>
        {/* The composer pads itself (COMPOSER_PAD_X); the rest lines it up with the page (PAGE_PAD). */}
        <View className="bg-background" style={{ paddingHorizontal: Math.max(0, pad - COMPOSER_PAD_X) }}>
          {create ? <Composer draftKey="quick-chat" placeholder={t('Nachricht an Ace …')} onSend={async (msg) => { if (!(await sendQuick(msg))) return false }} /> : <Watching />}
        </View>
      </KeyboardAvoider>}
      <Lightbox uri={lightbox?.uri ?? null} source={lightbox?.source} onClose={() => setLightbox(null)} />
    </View>
  )
}
/** Memo'd: a tab's root stays put while another tab is shown (docs/performance.md). */
export const QuickChat = memo(QuickChatRoot)
