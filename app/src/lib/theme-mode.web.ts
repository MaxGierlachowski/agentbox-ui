// Web: NativeWind's class-based dark mode (needed for the CSS variables) starts out "light" and does
// not follow the system for "system". Here "system" tracks prefers-color-scheme (macOS appearance in
// the desktop app) and sets light / dark explicitly, from before the first render on.
import { colorScheme } from 'nativewind'
import { THEME } from './theme'

export type ThemeMode = 'system' | 'light' | 'dark'
const mq = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null
let mode: ThemeMode = 'system'
let dark = 0
// index.html marks the pages that start dark (the introduction, the talk with Ace) until their screen keeps them so.
let first = !!mq && document.documentElement.classList.contains('dark')
function show() {
  const scheme = first || dark || mode === 'dark' || (mode === 'system' && mq?.matches) ? 'dark' : 'light'
  colorScheme.set(scheme)
  // The browser's own bar around the page.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => { m.content = THEME[scheme].background })
}
mq?.addEventListener('change', show)

export function applyTheme(next: ThemeMode) { mode = next; show() }
/** Dark whatever the owner's setting is, until the returned function runs. */
export function keepDark() {
  first = false
  dark++
  show()
  return () => { dark--; show() }
}

if (mq) {
  const saved = localStorage.getItem('hk_theme')
  if (saved === 'light' || saved === 'dark') mode = saved
  show()
}
