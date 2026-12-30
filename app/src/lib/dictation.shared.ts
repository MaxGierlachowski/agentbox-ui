// What the composer needs from live dictation, on every platform (dictation.ts, dictation.web.ts).
import { deviceLocale, lang } from './i18n'

export type DictationStart = 'listening' | 'denied'

export type Dictation = {
  /** A speech recognizer exists here. */
  available: boolean
  listening: boolean
  /** The Mac's own recognizer is ready: use it even after the WebView's failed. */
  onDevice?: boolean
  /**
   * onText gets everything said in this session so far (final and still changing words).
   * onEnd runs once when the session is over, with the recognizer's error code if it failed.
   */
  start(onText: (text: string) => void, onEnd: (error?: string) => void): Promise<DictationStart>
  /** Ends the session; the last words still arrive through onText. */
  stop(): void
  /** Ends the session without further callbacks. */
  cancel(): void
}

/** "de-DE" style tag for the recognizers; a bare "de" is not enough for iOS. */
export const speechLang = (() => {
  const base = deviceLocale.split('-u-')[0]
  return base.includes('-') ? base : lang === 'de' ? 'de-DE' : 'en-US'
})()

export { fluent } from './fluent'

export const joinWords = (a: string, b: string) => (a && b ? `${a} ${b}` : a || b)
