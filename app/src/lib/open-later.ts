// A sign in page whose address the box has to make first. Browsers only open a tab inside the click, so it opens
// empty and gets its address later; the desktop and phone apps hand the address to the system.
import { Platform } from 'react-native'
import { isDesktop, openExternal } from './desktop'
import { t } from './i18n'

export type LaterTab = { go: (url: string) => void; close: () => void }

/** Null when the browser did not allow the tab: show the address as a button. */
export function openLater(): LaterTab | null {
  if (Platform.OS !== 'web' || isDesktop) return { go: (url) => { openExternal(url) }, close: () => {} }
  const tab = window.open('', '_blank')
  if (!tab) return null
  tab.opener = null
  tab.document.title = 'Agentbox'
  tab.document.body.textContent = t('Die Anmeldung öffnet sich gleich …')
  return { go: (url) => { tab.location.href = url }, close: () => tab.close() }
}
