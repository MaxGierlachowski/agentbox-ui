// The desktop app's self-update (docs/desktop-app-updates.md), without platform imports: the shell's answers
// (desktop-app/src-tauri/src/updates.rs) in, what the notice and Settings → About show out. Unit-tested
// with node --test (app/test/desktop-update.test.ts); lib/desktop-update.ts wires it to the shell.

/** `update_check`: off = this build has no update key yet (the placeholder in tauri.conf.json). */
export type UpdateCheck =
  | { state: 'off' }
  | { state: 'none' }
  | { state: 'available'; version: string; currentVersion: string; notes: string | null; date: string | null }
export type AvailableUpdate = Extract<UpdateCheck, { state: 'available' }>

export type UpdateState = {
  off: boolean
  available: AvailableUpdate | null
  /** "Later" on the notice: that version is not offered again in this run of the app. */
  dismissed: string | null
  phase: 'idle' | 'checking' | 'installing'
  /** Download progress in percent while installing; null = unknown. */
  progress: number | null
  error: string | null
}

export type UpdateDeps = {
  /** null: the check failed (offline, no release yet, …). */
  check(): Promise<UpdateCheck | null>
  /** Downloads and verifies; resolves with an error message if it fails. */
  download(): Promise<string | null>
  /** Asked once the download is there: false keeps the app running (something unsent would be lost). */
  mayRestart(): Promise<boolean>
  /** Installs the download, then the app restarts; resolves with an error message if it fails. */
  install(): Promise<string | null>
}

export const progressPercent = (downloaded: number, total: number | null) =>
  total ? Math.min(100, Math.round((downloaded / total) * 100)) : null

export class UpdateController {
  state: UpdateState = { off: false, available: null, dismissed: null, phase: 'idle', progress: null, error: null }
  private deps: UpdateDeps
  private onChange: () => void
  /** The running check; one asked for meanwhile waits for its answer. */
  private checking: Promise<'off' | 'none' | 'available' | 'failed'> | null = null
  constructor(deps: UpdateDeps, onChange: () => void) {
    this.deps = deps
    this.onChange = onChange
  }

  private set(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch }
    this.onChange()
  }

  /** The update the notice offers, if any. */
  notice(): AvailableUpdate | null {
    const a = this.state.available
    return a && a.version !== this.state.dismissed && !this.state.off ? a : null
  }

  /** manual: the user asked (menu, Settings), so a version dismissed with "Later" is offered again. */
  async check(manual = false): Promise<'off' | 'none' | 'available' | 'failed'> {
    if (this.state.phase === 'installing') return 'available'
    this.checking ??= this.ask().finally(() => { this.checking = null })
    const r = await this.checking
    if (manual && r === 'available') this.set({ dismissed: null })
    return r
  }

  private async ask(): Promise<'off' | 'none' | 'available' | 'failed'> {
    this.set({ phase: 'checking' })
    const r = await this.deps.check()
    if (!r) { this.set({ phase: 'idle' }); return 'failed' }
    if (r.state === 'off') this.set({ phase: 'idle', off: true, available: null })
    else if (r.state === 'none') this.set({ phase: 'idle', off: false, available: null })
    else this.set({ phase: 'idle', off: false, available: r, error: null })
    return r.state
  }

  dismiss() {
    if (this.state.available) this.set({ dismissed: this.state.available.version })
  }

  progress(downloaded: number, total: number | null) {
    if (this.state.phase === 'installing') this.set({ progress: progressPercent(downloaded, total) })
  }

  /** False when nothing was installed (no offer, already running, restart declined, or it failed: see state.error). */
  async install(): Promise<boolean> {
    if (!this.state.available || this.state.phase === 'installing') return false
    // A background check may be running: wait for it, or the click would do nothing (and its answer would reset the phase).
    if (this.checking) {
      await this.checking
      if (!this.state.available || this.state.phase !== 'idle') return false
    }
    this.set({ phase: 'installing', progress: null, error: null })
    let error = await this.deps.download()
    if (!error) {
      if (!(await this.deps.mayRestart())) { this.set({ phase: 'idle', progress: null }); return false }
      error = await this.deps.install()
    }
    if (error) { this.set({ phase: 'idle', progress: null, error }); return false }
    return true
  }
}
