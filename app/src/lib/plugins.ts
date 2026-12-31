// Plugins in the app (ADR 0015): the backend's views (board, detail), moves and actions, and the approval
// flow of external actions. The app renders views with its own components (components/plugins/); no
// plugin code runs here. Views are cached like the board, so a plugin tab opens with the last state.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Blocks, BookOpen, Bookmark, Bot, Bug, Calendar, CheckSquare, FileText, Folder, GitBranch, Globe, Inbox, KeyRound, ListTodo, Mail, Puzzle, Rss, Star, type LucideIcon } from 'lucide-react-native'
import { VIEW_VERSION, isSettingHostCap, type ActionResult, type Approval, type BoardView, type ButtonDef, type DetailView, type OAuthStart, type PluginCapability, type PluginInfo, type PluginInstallRequest, type PluginLogEntry, type PluginStaged, type PluginUpdate, type PluginSectionView, type SectionActionResult, scopeNames } from '@shared/plugins'
export { scopeNames, whenHolds } from '@shared/plugins'
import { api, ApiError } from './connection'
import { loadPlugins, putPlugin, toast, useStore } from './store'
import { readCache, writeCache } from './cache'
import { lang, t } from './i18n'

/** Icons a manifest may name (lucide); anything else is a puzzle piece. */
const ICONS: Record<string, LucideIcon> = {
  puzzle: Puzzle, mail: Mail, inbox: Inbox, calendar: Calendar, 'list-todo': ListTodo, 'check-square': CheckSquare,
  'file-text': FileText, folder: Folder, globe: Globe, star: Star, rss: Rss, 'git-branch': GitBranch, bug: Bug, 'book-open': BookOpen, blocks: Blocks, bookmark: Bookmark, bot: Bot, 'key-round': KeyRound,
}
export const pluginIcon = (name?: string | null): LucideIcon => (name && ICONS[name]) || Puzzle

/** What a capability means, for the consent dialog; `oauth`: the provider and scopes of the plugin's oauth block. */
export function capabilityLabel(c: PluginCapability, oauth?: { provider: string; scopes: string[] } | null, p?: { id?: string; hosts?: Record<string, string | null>; settings?: { key: string; label: string }[] } | null) {
  // What the same host capability does for a bundled plugin that uses it differently (Proton Pass, ADR 0058).
  const own = p?.id ? OWN_CAPS[p.id]?.[c] : undefined
  if (own) return t(own)
  if (c.startsWith('hermes.rpc:')) return t('die Agent-Erweiterung „{id}“ aufrufen', { id: c.slice('hermes.rpc:'.length) })
  // net:setting:<key> (ADR 0029): the concrete host the setting names now, never just the key.
  if (isSettingHostCap(c)) {
    const key = c.slice('net:setting:'.length)
    const host = p?.hosts?.[c]
    const label = p?.settings?.find((s) => s.key === key)?.label || key
    return host ? t('über das Internet mit {host} sprechen (aus der Einstellung „{label}“)', { host, label }) : t('über das Internet mit dem Server aus der Einstellung „{label}“ sprechen (noch keiner eingetragen)', { label })
  }
  if (c.startsWith('net:')) return t('über das Internet mit {host} sprechen (nur https)', { host: c.slice('net:'.length) })
  if (c === 'oauth') return oauth ? t('sich mit deinem {provider}-Konto verbinden (Zugriff: {scopes}); die Schlüssel bleiben auf dem Backend', { provider: oauth.provider, scopes: scopeNames(oauth.scopes) }) : t('sich mit einem Konto verbinden (OAuth); die Schlüssel bleiben auf dem Backend')
  return t(({
    storage: 'eigene Daten auf dem Backend speichern',
    inbox: 'Einträge in der Inbox anlegen',
    push: 'Benachrichtigungen senden (ohne Inhalt)',
    'hermes.chat': 'sichtbare Chats mit Ace starten',
    'hermes.chat.events': 'mitbekommen, wie es in den eigenen Chats weitergeht (gestartet, Spalte, Antwort fertig)',
    'hermes.chat.embedded': 'einen eigenen Chat mit Ace je Eintrag führen, der nur in dessen Detail steht (nicht auf dem Board), und seine Antworten lesen; Ace arbeitet darin mit denselben Freigaben wie in jedem Chat',
    'hermes.llm': 'Text von Ace schreiben lassen (ohne Werkzeuge, mit Aces Modell)',
    'host.agents': 'deine Coding Agents an den Chats zeigen, ihre Fragen beantworten lassen und dafür Programme auf diesem Rechner starten',
    'host.limits': 'erkennen, wenn ein Konto sein Limit erreicht hat, und die Arbeit danach fortsetzen',
    'host.library': 'die Konten deiner Coding Agents in Skills & MCPs zeigen',
    'host.hermes': 'Ace und deine Profile so einrichten, dass sie Coding Agents beauftragen können; beim Ausschalten wird genau das wieder entfernt',
  } as Record<string, string>)[c] || c)
}

const OWN_CAPS: Record<string, Record<string, string>> = {
  'proton-pass': {
    'host.hermes': 'den gewählten Profilen Werkzeuge und einen Skill für den Tresor geben (nie Ace selbst); beim Ausschalten wird genau das wieder entfernt',
    'host.library': 'nur wenn du es einschaltest: dieselben Werkzeuge in die Konten deiner Coding Agents (Claude Code, Codex) schreiben',
  },
}

/** Bundled plugins in plain words; the manifest's own text is for "Details". */
const PLAIN: Record<string, string> = {
  paseo: 'Zeigt deine Coding Agents neben den Chats, sagt dir, wenn sie fertig sind, und lässt dich ihre Fragen beantworten.',
  'proton-pass': 'Experimentell, noch nicht mit einem echten Proton-Konto ausprobiert. Gibt deinen Agents Logins aus einem Proton-Pass-Tresor: suchen, neue Konten mit erzeugten Passwörtern speichern und Logins in den Browser eintragen, ohne sie zu sehen. Jeder Zugriff steht mit Begründung im Verlauf.',
}

/** A refusal of an owner-only plugin (ADR 0058) in the app's words; anything else as the backend said it. */
const refusal = (err: unknown) => (err instanceof ApiError && err.code === 'owner_only' ? t('Nur wer die Box besitzt, kann das verbinden und ändern.') : err instanceof Error ? err.message : String(err))
export const pluginDescription = (p: PluginInfo) => (PLAIN[p.id] ? t(PLAIN[p.id]) : p.description)

const enc = encodeURIComponent
const query = () => `v=${VIEW_VERSION}&lang=${lang}`
export const boardPath = (plugin: string, tab: string) => `/api/plugins/${enc(plugin)}/tabs/${enc(tab)}?${query()}`
export const detailPath = (plugin: string, item: string) => `/api/plugins/${enc(plugin)}/items/${enc(item)}?${query()}`
/** A Settings section a running plugin adds (ADR 0041): its view, and one of its actions (the view afresh). */
export const loadPluginSection = (plugin: string, section: string) => api<PluginSectionView>(`/api/plugins/${enc(plugin)}/sections/${enc(section)}?${query()}`, { timeoutMs: 30_000 })
export const runSectionAction = (plugin: string, section: string, action: string, input: Record<string, unknown>) =>
  api<SectionActionResult>(`/api/plugins/${enc(plugin)}/sections/${enc(section)}/actions/${enc(action)}?${query()}`, { method: 'POST', json: { input }, timeoutMs: 120_000 })
const cacheKey = (path: string) => `pview:${path.split('?')[0]}`

type ViewState<T> = { view: T | null; error: string | null; loading: boolean }

/**
 * A plugin view: the cached one at once, then the backend's; refetched whenever the plugin reports a
 * change (SSE `plugin`) and after `reload()`. `setView` replaces it (an action answered with the new view).
 */
export function usePluginView<T extends BoardView | DetailView>(plugin: string, path: string | null) {
  const rev = useStore((s) => s.pluginRev[plugin] || 0)
  const [st, setSt] = useState<ViewState<T>>(() => ({ view: path ? readCache<T>(cacheKey(path))?.data ?? null : null, error: null, loading: !!path }))
  const latest = useRef(path)
  latest.current = path
  const load = useCallback(async () => {
    if (!path) return
    setSt((s) => ({ ...s, loading: true }))
    try {
      const view = await api<T>(path, { timeoutMs: 60_000 })
      if (latest.current !== path) return
      writeCache(cacheKey(path), view, 300)
      setSt({ view, error: null, loading: false })
    } catch (err) {
      if (latest.current !== path) return
      setSt((s) => ({ ...s, error: err instanceof Error ? err.message : String(err), loading: false }))
    }
  }, [path])
  // A different item or tab: show its cached view right away instead of the previous one. Both effects also
  // run again when a hidden tab is shown (<Activity>, components/ui/page.tsx): only a new path or rev counts.
  const shown = useRef(path)
  useEffect(() => {
    if (shown.current === path) return
    shown.current = path
    setSt({ view: path ? readCache<T>(cacheKey(path))?.data ?? null : null, error: null, loading: !!path })
  }, [path])
  const loaded = useRef<string | null>(null)
  useEffect(() => {
    const key = `${path}#${rev}`
    if (loaded.current === key) return
    loaded.current = key
    load()
  }, [load, rev])
  const setView = useCallback((view: T) => { if (path) writeCache(cacheKey(path), view, 300); setSt({ view, error: null, loading: false }) }, [path])
  return { ...st, reload: load, setView }
}

/** The cached board of a plugin's tab (the detail view takes columns and allowed moves from it). */
export const cachedBoard = (plugin: string, tab: string) => readCache<BoardView>(cacheKey(boardPath(plugin, tab)))?.data ?? null

/** Columns a card in `from` may move to, by the board's `moves` (none listed = cannot move). */
export function moveTargets(board: BoardView | null, from: string | undefined) {
  if (!board || !from || !board.moves) return []
  const allowed = board.moves[from]
  if (!allowed) return []
  return board.columns.filter((c) => c.id !== from && (allowed === '*' || allowed.includes(c.id)))
}

export async function movePluginItem(plugin: string, item: string, to: string) {
  try {
    await api(`/api/plugins/${enc(plugin)}/items/${enc(item)}/move?${query()}`, { method: 'POST', json: { to } })
    return true
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error')
    return false
  }
}

export type ActionTarget = { plugin: string; item?: string; tab?: string }
const actionPath = (target: ActionTarget, action: string) => (target.item != null
  ? `/api/plugins/${enc(target.plugin)}/items/${enc(target.item)}/actions/${enc(action)}?${query()}`
  : `/api/plugins/${enc(target.plugin)}/tabs/${enc(target.tab || target.plugin)}/actions/${enc(action)}?${query()}`)

/**
 * Runs a button's action. An external action comes back with `needsApproval` first: `confirm` gets the
 * backend's summary (what exactly will happen) and only a yes sends the approval token back.
 * Returns the result, or null when cancelled or refused.
 */
export async function runPluginAction(
  target: ActionTarget, button: ButtonDef, input: Record<string, unknown>,
  confirm: (c: { title: string; text?: string; details?: string; confirmLabel: string; external: boolean }) => Promise<boolean>,
): Promise<Extract<ActionResult, { ok: true }> | null> {
  if (button.confirm && button.effect !== 'external') {
    if (!(await confirm({ title: button.confirm.title, text: button.confirm.text, confirmLabel: button.confirm.confirmLabel || button.label, external: false }))) return null
  }
  try {
    let r = await api<ActionResult>(actionPath(target, button.action), { method: 'POST', json: { input }, timeoutMs: 300_000 })
    if (!r.ok && r.needsApproval) {
      const a: Approval = r.approval
      const yes = await confirm({ title: button.confirm?.title || button.label, text: a.summary, details: a.details, confirmLabel: button.confirm?.confirmLabel || button.label, external: true })
      if (!yes) return null
      r = await api<ActionResult>(actionPath(target, button.action), { method: 'POST', json: { input, approval: a.token }, timeoutMs: 300_000 })
    }
    if (!r.ok) return null
    if (r.message) toast(r.message, 'success')
    return r
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error')
    return null
  }
}

// ---------- OAuth connection (plugins with an oauth block, ADR 0024) ----------

/** Step 1: the provider's consent page; the client opens it. The redirect lands on the backend's loopback address. */
export const startPluginOAuth = (id: string) => api<OAuthStart>(`/api/plugins/${enc(id)}/oauth/start`, { method: 'POST', json: {}, timeoutMs: 30_000 })

/** A device without the backend's loopback: the address the browser ended up on, pasted. Throws with the backend's message. */
export async function completePluginOAuth(id: string, url: string) {
  const r = await api<{ ok: true; account: string | null; plugin: PluginInfo }>(`/api/plugins/${enc(id)}/oauth/complete`, { method: 'POST', json: { url }, timeoutMs: 60_000 })
  putPlugin(r.plugin)
  return r
}

/** Revokes the grant at the provider (when it can) and forgets the tokens. */
export async function disconnectPluginOAuth(id: string) {
  try {
    const r = await api<{ ok: true; plugin: PluginInfo }>(`/api/plugins/${enc(id)}/oauth/disconnect`, { method: 'POST', json: {}, timeoutMs: 30_000 })
    putPlugin(r.plugin)
    return true
  } catch (err) {
    toast(message(err), 'error')
    return false
  }
}

/** PUT /api/plugins/:id; on a refusal the message (e.g. "needs consent to …") is shown and null returned. */
export async function updatePlugin(id: string, body: PluginUpdate): Promise<PluginInfo | null> {
  try {
    const p = await api<PluginInfo>(`/api/plugins/${enc(id)}`, { method: 'PUT', json: body })
    putPlugin(p)
    return p
  } catch (err) {
    toast(refusal(err), 'error')
    if (err instanceof ApiError) loadPlugins()
    return null
  }
}

// ---------- install, remove, reload, logs (Settings → Plugins) ----------

const message = refusal

/** Step 1 of an install: the backend unpacks and checks the ZIP (or downloads the URL); nothing runs yet. Throws with the backend's message. */
export const stagePlugin = (req: PluginInstallRequest) => api<PluginStaged>('/api/plugins/install', { method: 'POST', json: req, timeoutMs: 120_000 })

/** Step 2: install what was staged (switched off). `replace` confirms an update of an installed plugin. Throws with the backend's message. */
export async function confirmPluginInstall(token: string, replace = false) {
  const r = await api<{ plugin: PluginInfo }>('/api/plugins/install/confirm', { method: 'POST', json: { token, replace }, timeoutMs: 60_000 })
  putPlugin(r.plugin)
  return r.plugin
}

/** Removes an installed plugin with its settings, secrets and data; bundled ones can only be switched off. */
export async function removePlugin(id: string) {
  try {
    await api(`/api/plugins/${enc(id)}`, { method: 'DELETE' })
    await loadPlugins()
    return true
  } catch (err) {
    toast(message(err), 'error')
    return false
  }
}

/** Runs a check's fix (PluginInfo.checks[].action), e.g. an install; may take minutes. Shows the message, returns the new info. */
export async function runPluginCheck(id: string, checkId: string, actionId: string) {
  try {
    const r = await api<{ ok: boolean; message?: string; plugin?: PluginInfo }>(`/api/plugins/${enc(id)}/checks/${enc(checkId)}/${enc(actionId)}`, { method: 'POST', json: {}, timeoutMs: 600_000 })
    if (r.plugin) putPlugin(r.plugin)
    if (r.message) toast(r.message, r.ok ? 'success' : 'error')
    else if (!r.ok) toast(t('Einrichten fehlgeschlagen'), 'error')
    return r.ok
  } catch (err) {
    toast(message(err), 'error')
    return false
  }
}

/** Stops the plugin, loads its code again and starts it (when switched on). */
export async function reloadPlugin(id: string) {
  try {
    const p = await api<PluginInfo>(`/api/plugins/${enc(id)}/reload`, { method: 'POST', timeoutMs: 60_000 })
    putPlugin(p)
    toast(p.state === 'error' ? t('Neu geladen, mit Fehler') : t('Neu geladen'), p.state === 'error' ? 'error' : 'success')
    return p
  } catch (err) {
    toast(message(err), 'error')
    return null
  }
}

/** The plugin's last log lines (newest last). */
export const pluginLogs = (id: string) => api<{ logs: PluginLogEntry[] }>(`/api/plugins/${enc(id)}/logs`).then((r) => r.logs)

/** Web and desktop: a .zip from a file dialog, as base64 (max. 10 MB, as the backend). */
export const MAX_PLUGIN_ZIP = 10 * 1024 * 1024
export async function fileToUpload(f: File): Promise<{ name: string; data: string } | { error: string }> {
  if (!/\.zip$/i.test(f.name) && f.type !== 'application/zip' && f.type !== 'application/x-zip-compressed') return { error: t('Keine ZIP-Datei') }
  if (f.size > MAX_PLUGIN_ZIP) return { error: t('Zu groß (max. 10 MB)') }
  const u = new Uint8Array(await f.arrayBuffer())
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return { name: f.name, data: btoa(s) }
}
