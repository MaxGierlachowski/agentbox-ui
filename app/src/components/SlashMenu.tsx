// The menu behind "/" in a chat: the skills and commands this chat can run, over the message field. The field keeps
// the focus; ↑ ↓ choose, Enter or Tab take one, Escape closes.
import { useEffect, useId, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import type { SlashCommand } from '@shared/types'
import { Text } from '@/components/ui/text'
import { filterCommands, pickedText, slashQuery } from '@/lib/slash-menu'
import { slashCommands } from '@/lib/store'
import { isWebDesktop as D } from '@/lib/web-input'
import { shadow } from '@/lib/shadow'
import { cn } from '@/lib/utils'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'

const GROUP: Record<SlashCommand['kind'], string> = { shortcut: 'Schnellzugriff', skill: 'Skills', command: 'Befehle' }
const WEB = Platform.OS === 'web'

/**
 * `sessionId`: the chat, or undefined for a field without commands. `onKey` says whether the menu took the key;
 * `field` goes onto the TextInput (screen readers hear the chosen row while the field keeps the focus).
 */
export function useSlashMenu(sessionId: string | undefined, text: string, setText: (text: string) => void) {
  const query = sessionId ? slashQuery(text) : null
  const open = query !== null
  const [loaded, setLoaded] = useState<{ commands: SlashCommand[]; failed?: boolean } | null>(null)
  const [closed, setClosed] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  // Asked each time the menu opens: a skill added meanwhile is there. The last list shows until the answer comes.
  useEffect(() => {
    if (!open || !sessionId) { setClosed(false); return }
    let current = true
    slashCommands(sessionId).then((commands) => current && setLoaded({ commands }), () => current && setLoaded((last) => last?.commands.length ? last : { commands: [], failed: true }))
    return () => { current = false }
  }, [open, sessionId])
  useEffect(() => setActive(0), [query])

  const shown = open && !closed && loaded ? filterCommands(loaded.commands, query) : []
  const index = Math.min(active, shown.length - 1)
  const pick = (command: SlashCommand) => { haptic('select'); setText(pickedText(command)) }
  const onKey = (key: string) => {
    if (!shown.length) return false
    if (key === 'Escape') setClosed(true)
    else if (key === 'ArrowDown') setActive((index + 1) % shown.length)
    else if (key === 'ArrowUp') setActive((index - 1 + shown.length) % shown.length)
    // The whole name is there: Enter sends it.
    else if (key === 'Tab' || (key === 'Enter' && shown[index].name.toLowerCase() !== query)) pick(shown[index])
    else return false
    return true
  }
  const rowId = (row: number) => `${listId}-${row}`
  const field = shown.length ? { 'aria-autocomplete': 'list', 'aria-controls': listId, 'aria-activedescendant': rowId(index) } : {}
  const menu = shown.length
    ? <Menu id={listId} rowId={rowId} commands={shown} grouped={!query} active={index} onActive={setActive} onPick={pick} />
    : open && !closed && loaded?.failed ? <Panel><Text className="px-3 py-2.5 text-sm text-muted-foreground">{t('Befehle sind gerade nicht verfügbar')}</Text></Panel> : null
  return { menu, onKey, field }
}

/** Over the field on the web; on phones above it in the layout (Android neither draws nor taps outside a parent). */
function Panel({ children }: { children: React.ReactNode }) {
  return (
    <View className={cn('overflow-hidden rounded-lg border border-foreground/10 bg-popover', WEB && 'absolute inset-x-3 bottom-full z-10 mb-1')} style={shadow('md')} testID="slash-menu">
      {children}
    </View>
  )
}

function Menu({ id, rowId, commands, grouped, active, onActive, onPick }: {
  id: string; rowId: (row: number) => string; commands: SlashCommand[]; grouped: boolean; active: number
  onActive: (row: number) => void; onPick: (command: SlashCommand) => void
}) {
  const { height } = useWindowDimensions()
  const byKey = useRef(active)
  useEffect(() => {
    if (WEB && byKey.current !== active) document.getElementById(rowId(active))?.scrollIntoView({ block: 'nearest' })
    byKey.current = active
  }, [active])
  return (
    <Panel>
      <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: Math.min(D ? 320 : 280, height * 0.4) }} contentContainerClassName="p-1" id={id} {...({ role: WEB ? 'listbox' : 'list' } as object)} aria-label={t('Skills und Befehle')}>
        {commands.map((command, row) => (
          <View key={command.name} role="presentation">
            {grouped && command.kind !== commands[row - 1]?.kind && <Text className={cn('px-2 pb-1 text-xs font-medium text-muted-foreground', row ? 'pt-3' : 'pt-1.5')}>{t(GROUP[command.kind])}</Text>}
            <Pressable
              id={rowId(row)}
              role="option"
              aria-selected={row === active}
              tabIndex={-1}
              onPress={() => onPick(command)}
              onHoverIn={() => { byKey.current = row; onActive(row) }}
              // The field keeps the focus (and the phone its keyboard).
              {...(WEB ? ({ onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() } as object) : {})}
              className={cn('rounded-md px-2 active:bg-accent', D ? 'h-8 flex-row items-center gap-3' : 'min-h-12 justify-center py-1.5', WEB && row === active && 'bg-accent')}
            >
              <Text className={cn('font-medium', D ? 'min-w-32 max-w-[50%] shrink-0 text-sm' : 'text-touch')} numberOfLines={1}>/{command.name}</Text>
              {!!command.description && <Text className={cn('text-muted-foreground', D ? 'min-w-0 flex-1 text-dense' : 'text-dense')} numberOfLines={1}>{command.description}</Text>}
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </Panel>
  )
}
