import { router } from 'expo-router'
import { SearchPanel } from '@/components/SearchPanel'
import { runSearchCommand, showThread } from '@/lib/nav'

/** Search as a screen (phone). The wide layout opens the same panel as the ⌘K palette. */
export default function Search() {
  return <SearchPanel onCommand={(id) => { router.back(); runSearchCommand(id) }} onClose={() => router.back()} onPick={(id, msgId) => showThread(id, { replace: true, highlight: msgId })} />
}
