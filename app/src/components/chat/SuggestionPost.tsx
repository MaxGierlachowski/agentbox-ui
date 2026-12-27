// An app or a skill Ace suggests in the first two weeks (ADR 0050), under his message in the Chat tab and in its thread:
// what it is, the tasks that made him think of it, and the answers. "Einrichten" opens the normal install dialog;
// nothing is set up without it. The first post (`intro`) says that he looks and offers to turn it off.
import { useState, useSyncExternalStore } from 'react'
import { Pressable, View } from 'react-native'
import { AlarmClock, Check, Plug, Sparkles, X } from 'lucide-react-native'
import type { BotSuggestion, QuickChat } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { FinderDialog } from '@/components/library/Finder'
import { botPostChoice } from '@/lib/store'
import { showSettings, showThread } from '@/lib/nav'
import { t } from '@/lib/i18n'

// The install dialog, mounted once in the root layout: inside the feed its taps would also open the row, and an answered
// post leaves the feed while the dialog is still open.
type Setup = Exclude<BotSuggestion, { kind: 'intro' }> & { postId: string }
let setup: Setup | null = null
const listeners = new Set<() => void>()
const openSetup = (next: Setup | null) => { setup = next; listeners.forEach((f) => f()) }

export function SuggestionSetupHost() {
  const open = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => setup)
  if (!open) return null
  const { postId, kind, id, name } = open
  return (
    <FinderDialog kind={kind === 'mcp' ? 'mcps' : 'skills'} start={{ at: 'entry', id, name }}
      onInstalled={(installed) => { if (installed === id) void botPostChoice(postId, 'yes') }} onClose={() => openSetup(null)} />
  )
}

export function SuggestionPost({ item }: { item: QuickChat }) {
  const { suggestion, state, name } = item.bot!
  const [busy, setBusy] = useState(false)
  if (!suggestion) return null
  const answer = (choice: 'yes' | 'later' | 'no') => { setBusy(true); void botPostChoice(item.id, choice).finally(() => setBusy(false)) }
  const isIntro = suggestion.kind === 'intro'
  const isOpen = !state || state === 'later'
  const outcome = isIntro
    ? (state === 'no' ? t('Vorschläge ausgeschaltet') : t('Verstanden'))
    : (state === 'no' ? t('Abgelehnt, {name} schlägt das nicht noch einmal vor', { name }) : t('Eingerichtet'))
  return (
    <View className="gap-2.5" testID={`suggestion-${item.id}`}>
      {suggestion.kind !== 'intro' && (
        <>
          <View className="max-w-md flex-row items-center gap-3 rounded-lg border border-border bg-card p-3">
            <Icon as={suggestion.kind === 'mcp' ? Plug : Sparkles} size={18} tone="muted-foreground" />
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-semibold">{suggestion.name}</Text>
              <Text className="text-xs text-muted-foreground">{suggestion.summary}</Text>
            </View>
          </View>
          <View className="gap-1">
            <Text className="text-xs text-muted-foreground">{t('Aufgefallen bei')}</Text>
            {suggestion.seen.map((task) => (
              <Pressable key={task.id} onPress={() => showThread(task.id)} accessibilityRole="link" className="self-start py-0.5" testID={`suggestion-task-${task.id}`}>
                <Text className="text-label text-primary" numberOfLines={1}>{task.title}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {isOpen ? (
        <View className="flex-row flex-wrap items-center gap-2">
          {suggestion.kind === 'intro'
            ? <Button size="sm" disabled={busy} onPress={() => answer('yes')} testID="suggestion-ok"><Icon as={Check} size={14} tone="primary-foreground" /><Text>{t('Verstanden')}</Text></Button>
            : <Button size="sm" disabled={busy} onPress={() => openSetup({ postId: item.id, ...suggestion })} testID="suggestion-setup"><Text>{t('Einrichten')}</Text></Button>}
          {!isIntro && !item.snoozedUntil && (
            <Button size="sm" variant="outline" disabled={busy} onPress={() => answer('later')} testID="suggestion-later"><Icon as={AlarmClock} size={14} /><Text>{t('Später')}</Text></Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onPress={() => answer('no')} testID="suggestion-no">
            <Icon as={X} size={14} tone="muted-foreground" /><Text>{isIntro ? t('Vorschläge ausschalten') : t('Nein')}</Text>
          </Button>
        </View>
      ) : <Text className="text-label text-muted-foreground" testID="suggestion-outcome">{outcome}</Text>}
      <Pressable onPress={() => showSettings('bot')} accessibilityRole="link" className="self-start py-0.5" testID="suggestion-settings">
        <Text className="text-xs text-muted-foreground underline">{t('Einstellungen dazu')}</Text>
      </Pressable>
    </View>
  )
}
