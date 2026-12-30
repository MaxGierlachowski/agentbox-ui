// The first look at a new box: instead of four empty columns, what the board is for and the way to start.
import { LayoutGrid, Plus } from 'lucide-react-native'
import { DEFAULT_PROJECT } from '@shared/types'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useSetupCards } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { showNewChat } from '@/lib/nav'
import { useStore } from '@/lib/store'
import { useCan } from '@/lib/me'

/** Loaded, and no card anywhere: nothing filtered out, nothing archived, nothing left to set up. */
export function useBoardEmpty() {
  const empty = useStore((s) => s.boardAt !== null && !Object.keys(s.sessions).length && !s.nextCursor && !s.boardArchive.count && s.project === DEFAULT_PROJECT && !s.labelFilter.length)
  return !useSetupCards().length && empty
}

export function EmptyBoard() {
  if (!useCan('cards.create')) return <EmptyState icon={LayoutGrid} title={t('Noch keine Karten')} text={t('Hier siehst du, woran Ace für das Team arbeitet.')} testID="board-empty" />
  return (
    <EmptyState icon={LayoutGrid} title={t('Gib Ace die erste Aufgabe')} text={t('Jeder Chat wird hier zu einer Karte. Du siehst, woran Ace arbeitet, wo eine Antwort von dir fehlt und was fertig ist.')} testID="board-empty">
      <Button size="sm" onPress={showNewChat}><Icon as={Plus} size={16} tone="primary-foreground" /><Text>{t('Neuer Chat')}</Text></Button>
    </EmptyState>
  )
}
