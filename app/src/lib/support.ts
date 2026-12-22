// Support chat with the developer (app/support.tsx), on a self-hosted Chatwoot. Nothing is sent before the first
// message: only then the app creates a contact there and keeps its random id on this device. There is no push:
// the chat reloads while it is open, and the app looks for a new reply when it starts or comes back.
import { AppState, Platform } from 'react-native'
import { router } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { t } from './i18n'
import { toastAction } from './store'
import { supportApi, UnknownContact, type SupportMessage } from './support-api'

/** A fork points this at its own Chatwoot API inbox, or sets it to '' to leave the support chat out. */
const INBOX_URL = process.env.EXPO_PUBLIC_SUPPORT_INBOX_URL
  ?? 'https://support.agentbox.hosting.home.mxgi.io/public/api/v1/inboxes/4vjZ7NdFqgbmVWwvFgEihYWc'
export const supportEnabled = !!INBOX_URL
export const SUPPORT_PRIVACY_URL = 'https://maxgierlachowski.github.io/agentbox-ui/privacy/#support'

const CONTACT_KEY = 'hk_support_contact'
const READ_KEY = 'hk_support_read'
const api = supportApi(INBOX_URL)
let chatOpen = false
export const setSupportOpen = (open: boolean) => { chatOpen = open }

/** All messages, oldest first; [] before the first message (without asking the server). */
export async function loadSupport(): Promise<SupportMessage[]> {
  const contact = await AsyncStorage.getItem(CONTACT_KEY)
  if (!contact) return []
  try {
    return await api.messages(contact)
  } catch (e) {
    if (!(e instanceof UnknownContact)) throw e
    await AsyncStorage.removeItem(CONTACT_KEY)
    return []
  }
}

async function createContact() {
  const contact = await api.createContact('Agentbox UI', { app_version: String(Constants.expoConfig?.version || ''), platform: Platform.OS })
  await AsyncStorage.setItem(CONTACT_KEY, contact)
  return contact
}

export async function sendSupport(text: string) {
  const known = await AsyncStorage.getItem(CONTACT_KEY)
  try {
    await api.send(known ?? await createContact(), text)
  } catch (e) {
    if (!known || !(e instanceof UnknownContact)) throw e
    await api.send(await createContact(), text)
  }
}

const lastReply = (messages: SupportMessage[]) => messages.findLast((m) => m.fromTeam)?.id ?? 0
export const markSupportRead = (messages: SupportMessage[]) => AsyncStorage.setItem(READ_KEY, String(lastReply(messages)))

let announced = 0
async function checkReplies() {
  if (chatOpen) return
  const last = lastReply(await loadSupport())
  if (last <= announced || last <= Number(await AsyncStorage.getItem(READ_KEY))) return
  announced = last
  toastAction(t('Neue Antwort vom Support'), 'info', { label: t('Öffnen'), run: () => router.push('/support') })
}

/** Looks for a reply now and whenever the app comes back to the foreground: a toast, once per start until the chat was opened. */
export function watchSupportReplies() {
  if (!supportEnabled) return () => {}
  const check = () => { checkReplies().catch(() => {}) }
  check()
  const sub = AppState.addEventListener('change', (state) => { if (state === 'active') check() })
  return () => sub.remove()
}
