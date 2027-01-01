// The app's type and spacing scale for a phone (touch) and the desktop (a mouse), docs/design.md "Typography" and
// "Layout". The font sizes are CSS variables: src/global.css carries the phone's, PlatformShell.web.tsx puts the
// desktop's on <html> before the first render. Spacing values are read in code (page.tsx, the thread, cards).
import { isWebDesktop as D } from './web-input'

/** Font sizes and line heights in px, by the variable's name (--text-meta …). */
export const TYPE = {
  phone: { 'text-meta': 13, 'text-label': 15, 'text-dense': 15, 'text-touch': 17, 'text-title': 20, 'text-xs': 13, 'leading-xs': 18, 'text-sm': 15, 'leading-sm': 21, 'text-base': 17, 'leading-base': 24 },
  desktop: { 'text-meta': 12, 'text-label': 14, 'text-dense': 14, 'text-touch': 15, 'text-title': 18, 'text-xs': 12, 'leading-xs': 16, 'text-sm': 14, 'leading-sm': 20, 'text-base': 16, 'leading-base': 24 },
} as const

/**
 * Spacing shared by the screens, in px. A phone gets more air than the desktop (Doop "feature/mobile-spacing-test",
 * merged into main): list margins 20, chat margins 24, 16 between cards and 24 between chat rows on a phone;
 * 20 / 24 / 12 / 16 on the desktop.
 */
export const SPACE = D
  ? { chatPad: 24, chatGap: 16, cardGap: 12, cardPad: 14, cardInner: 10, section: 28, rowPadY: 12, rowMin: 56 }
  : { chatPad: 24, chatGap: 24, cardGap: 16, cardPad: 16, cardInner: 12, section: 32, rowPadY: 16, rowMin: 64 }
