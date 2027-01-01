// What the phone's screen and the desktop app's window share about the box's browser (ADR 0059), without React Native
// (test/box-browser.test.ts): what a failed load means, and how long control lasts.

/** The box takes control back after 15 minutes. */
export const RENEW_MS = 5 * 60_000
/** Longer in the background and the owner hands control back; the connection to the page ends too. */
export const BACKGROUND_MS = 60_000

/** What the browser screen shows over (or instead of) the page. */
export type BrowserState = 'starting' | 'ready' | 'lost' | 'stopped' | 'forbidden' | 'offline'

/** A failed load of the page itself: the box refuses (no right), its proxy has no browser behind it, or nothing answers. */
export function stateForStatus(status: number): 'forbidden' | 'stopped' | 'lost' {
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 404) return 'stopped'
  return 'lost'
}

/** Takes control now and renews it before the box takes it back; the returned function hands it back. */
export function renewing(lock: (locked: boolean) => void): () => void {
  lock(true)
  const timer = setInterval(() => lock(true), RENEW_MS)
  return () => { clearInterval(timer); lock(false) }
}
