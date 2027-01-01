// The box's own Chrome (its page /browser/ on an agentbox) shown by the app itself (ADR 0059): on the phone in a screen
// of the app, in the desktop app in a window of its own, both through a guarded proxy on 127.0.0.1 over the app's own
// connection (app/modules/expo-iroh/rust/box-browser-proxy). A browser tab on a page the box serves opens it in a tab
// (components/setup/BoxBrowser.web.tsx). What they share: who has control and what a failed load means.
import { boxPost } from './box-api'
import { MISSING_RIGHT } from '@shared/rights'
import { renewing } from './box-browser-state'
import { ApiError } from './connection'

export { BACKGROUND_MS, RENEW_MS, stateForStatus, type BrowserState } from './box-browser-state'

/** The owner has control while the page shows, and hands it back when it goes: renewed so the box does not take it back. */
export function holdControl(onForbidden?: () => void) {
  return renewing((locked) => {
    boxPost('browser/setLock', { locked }).catch((e) => {
      // Offline: the page's own load tells. Without the right the page would not load either.
      if (locked && e instanceof ApiError && e.code === MISSING_RIGHT) onForbidden?.()
    })
  })
}
