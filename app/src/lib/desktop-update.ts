// The desktop app's self-update (docs/desktop-app-updates.md) wired to the shell: a check shortly after start
// and every 6 hours, "Check for Updates…" in the app menu, download progress. The notice is
// components/NewVersionHint.tsx, the button Settings → About. Rules and state: desktop-update-core.ts.
// In a browser and the phone app every check answers null: nothing ever shows.
import { useSyncExternalStore } from 'react'
import { checkAppUpdate, downloadAppUpdate, installAppUpdate, isDesktop, onShellAction, onShellEvent } from './desktop'
import { UpdateController, type UpdateState } from './desktop-update-core'
import { confirm } from './confirm'
import { wishBoxUpdates } from './box-update'
import { toast } from './store'
import { t } from './i18n'
import { unsentState } from './unsent'

const FIRST_CHECK_MS = 20_000
const CHECK_EVERY_MS = 6 * 60 * 60_000

const listeners = new Set<() => void>()
/** The restart loses everything unsent, also what was typed or recorded during the download: ask if there is any. */
const mayRestart = async () => unsentState() === 'none'
  || confirm(t('Jetzt neu starten?'), t('Ungesendete Entwürfe, Anhänge und Aufnahmen gehen beim Neustart verloren.'), t('Neu starten'))
const updates = new UpdateController({ check: checkAppUpdate, download: downloadAppUpdate, mayRestart, install: installAppUpdate }, () => listeners.forEach((l) => l()))
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const useAppUpdate = (): UpdateState => useSyncExternalStore(subscribe, () => updates.state)
export const updateNotice = () => updates.notice()
export const dismissUpdate = () => updates.dismiss()

/** Desktop app only (PlatformShell.web.tsx): the periodic checks, the menu item and the progress events. */
export function startUpdateChecks(): () => void {
  if (!isDesktop) return () => {}
  const first = setTimeout(() => { void updates.check() }, FIRST_CHECK_MS)
  const every = setInterval(() => { void updates.check() }, CHECK_EVERY_MS)
  const offMenu = onShellAction((id) => { if (id === 'check-updates') void checkForUpdates() })
  const offProgress = onShellEvent<{ downloaded: number; total: number | null }>('update-progress', (p) => updates.progress(p.downloaded, p.total))
  return () => { clearTimeout(first); clearInterval(every); offMenu(); offProgress() }
}

/** The user asked (menu, Settings → About): check now and say what came out; a found update shows the notice. */
export async function checkForUpdates() {
  const r = await updates.check(true)
  if (r === 'none') toast(t('Agentbox ist aktuell'), 'success')
  else if (r === 'off') toast(t('Updates sind in dieser Version nicht eingerichtet'), 'info')
  else if (r === 'failed') toast(t('Suche nach Updates fehlgeschlagen'), 'error')
}

/** Download, ask if something is unsent, install, restart. The box follows after that (lib/box-update.ts). */
export async function installUpdate() {
  await wishBoxUpdates()
  if (!(await updates.install()) && updates.state.error) toast(t('Update fehlgeschlagen'), 'error', null, updates.state.error)
}
