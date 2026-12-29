import { router } from 'expo-router'
import { SearchPanel } from '@/components/SearchPanel'
import { useCarMode } from '@/lib/car-mode'
import { runSearchCommand, showThread } from '@/lib/nav'

/** Search as a screen (phone). The wide layout opens the same panel as the ⌘K palette. */
export default function Search() {
  const car = useCarMode()
  return <SearchPanel onCommand={car ? (id) => { router.back(); runSearchCommand(id) } : undefined} onClose={() => router.back()} onPick={(id, msgId) => showThread(id, { replace: true, highlight: msgId })} />
}
