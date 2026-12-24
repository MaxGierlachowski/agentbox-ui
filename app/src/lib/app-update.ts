// Update prompts of the native app (docs/app-updates.md), wired to the native module (modules/app-update), the
// network and storage. Rules and state: app-update-core.ts. The prompt: components/AppUpdatePrompt.tsx (native only;
// the web app and the desktop app have their own, components/NewVersionHint.tsx).
import { useSyncExternalStore } from 'react'
import { Linking, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import Native from '../../modules/app-update'
import { AppUpdater, sourceOf, type Installed } from './app-update-core'

const KEY = 'hk_app_update_later'
const TIMEOUT_MS = 10_000

let installed: Promise<Installed> | null = null
const native = () => { if (!Native) throw new Error('no app-update module'); return Native }

async function getJson(url: string) {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(url, { signal: abort.signal, cache: 'no-store', credentials: 'omit' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json() as unknown
  } finally { clearTimeout(timer) }
}

const listeners = new Set<() => void>()
const updater = new AppUpdater({
  installed: async () => (installed ??= native().installed().then((f) => (
    { source: sourceOf(Platform.OS, f.origin), id: f.id, version: f.version, build: f.build, country: f.country, osVersion: String(Platform.Version) }
  ))),
  getJson,
  feedUrl: String(Constants.expoConfig?.extra?.testflightFeed || ''),
  checkPlay: async () => native().checkPlay(),
  startPlay: async () => native().startPlay(),
  completePlay: async () => native().completePlay(),
  open: (url) => Linking.openURL(url),
  load: () => AsyncStorage.getItem(KEY),
  save: (v) => AsyncStorage.setItem(KEY, v),
  now: Date.now,
}, () => listeners.forEach((l) => l()))
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** Waiting for a quiet moment. */
export const useUpdateOffer = () => useSyncExternalStore(subscribe, () => updater.offer)
/** To show in the sheet. */
export const useUpdateSheet = () => useSyncExternalStore(subscribe, () => updater.sheet)
export const checkForAppUpdate = () => { void updater.check() }
export const presentAppUpdate = () => { void updater.present() }
export const dismissAppUpdate = () => { void updater.dismiss() }
export const acceptAppUpdate = () => { void updater.accept() }
export const watchPlayDownload = () => {
  const sub = Native?.addListener('onDownloaded', ({ build }) => { void updater.downloaded(build) })
  return () => sub?.remove()
}
