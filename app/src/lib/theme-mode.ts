// Light / dark / system. Native: NativeWind follows the OS for "system". Web: theme-mode.web.ts.
import { colorScheme } from 'nativewind'

export type ThemeMode = 'system' | 'light' | 'dark'
let mode: ThemeMode = 'system'
let dark = 0
const show = () => colorScheme.set(dark ? 'dark' : mode)

export function applyTheme(next: ThemeMode) { mode = next; show() }
/** Dark whatever the owner's setting is, until the returned function runs. */
export function keepDark() {
  dark++
  show()
  return () => { dark--; show() }
}
