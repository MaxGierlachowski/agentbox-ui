// Support chat with the developer (app/support.tsx), on a self-hosted Chatwoot. Nothing is sent before the first
// message: only then the app creates a contact there and keeps its random id on this device. There is no push:
// the chat reloads while it is open, and the app looks for a new reply when it starts or comes back.
import { AppState, Platform } from 'react-native'
import { router } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { createChatwoot, lastReplyId, UnknownContact, type ChatMessage } from '@mxgi/app-kit/chatwoot'
import { proto } from '@/proto/state'
import { t } from './i18n'
import { toastAction } from './store'

/** A fork points this at its own Chatwoot API inbox, or sets it to '' to leave the support chat out. */
const INBOX_URL = process.env.EXPO_PUBLIC_SUPPORT_INBOX_URL
  ?? 'https://support.hosting.home.mxgi.io/public/api/v1/inboxes/4vjZ7NdFqgbmVWwvFgEihYWc'
export const supportEnabled = !!INBOX_URL
export const SUPPORT_PRIVACY_URL = 'https://maxgierlachowski.github.io/agentbox-ui/privacy/#support'

const CONTACT_KEY = 'hk_support_contact'
const READ_KEY = 'hk_support_read'
// No server of ours in between, so no secret either: the inbox identifier is public, and the contact's random id
// (returned once, kept on this device) is the key to its messages.
const api = createChatwoot({ url: INBOX_URL })
let chatOpen = false
export const setSupportOpen = (open: boolean) => { chatOpen = open }

/** All messages, oldest first; [] before the first message (without asking the server). */
/** The prototype sends nothing: the chat stays in the page. */
const local: ChatMessage[] = []
export async function loadSupport(): Promise<ChatMessage[]> {
  if (proto) return [...local]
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
  const contact = await api.createContact({ name: 'Agentbox', attributes: { app_version: String(Constants.expoConfig?.version || ''), platform: Platform.OS } })
  await AsyncStorage.setItem(CONTACT_KEY, contact)
  return contact
}

export async function sendSupport(text: string) {
  if (proto) {
    local.push({ id: local.length + 1, text, fromTeam: false, author: null, at: Date.now() })
    if (local.length === 1) local.push({ id: 2, text: 'Thank you. In the prototype nobody reads this, in the real product a person answers here.', fromTeam: true, author: 'Agentbox', at: Date.now() })
    return
  }
  const known = await AsyncStorage.getItem(CONTACT_KEY)
  try {
    await api.send(known ?? await createContact(), text)
  } catch (e) {
    if (!known || !(e instanceof UnknownContact)) throw e
    await api.send(await createContact(), text)
  }
}

export const markSupportRead = (messages: ChatMessage[]) => AsyncStorage.setItem(READ_KEY, String(lastReplyId(messages)))

let announced = 0
async function checkReplies() {
  if (chatOpen) return
  const last = lastReplyId(await loadSupport())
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
