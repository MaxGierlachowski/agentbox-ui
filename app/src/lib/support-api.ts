// The support chat's Chatwoot client: the public client API of an API inbox, called straight from the app.
// Agentbox UI has no server of its own in between, so there is no secret here either: the inbox identifier is
// public, and a contact's random source id (returned once, kept on this device) is the key to its messages.
export type SupportMessage = { id: number; text: string; fromTeam: boolean; author: string | null; at: number }

type Conversation = { id: number; status: string }
type RawMessage = { id: number; content: string | null; message_type: number; created_at: number; private?: boolean; sender?: { available_name?: string; name?: string } }

const INCOMING = 0
const OUTGOING = 1

/** The support server no longer knows this contact (its data was deleted there). */
export class UnknownContact extends Error {}

export function supportApi(inboxUrl: string, fetchFn: typeof fetch = (...args) => fetch(...args)) {
  async function call<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetchFn(`${inboxUrl}${path}`, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.status === 404) throw new UnknownContact()
    if (!res.ok) throw new Error(`Support: HTTP ${res.status}`)
    return res.json() as Promise<T>
  }

  const conversations = (contact: string) => call<Conversation[]>(`/contacts/${contact}/conversations`)

  return {
    async createContact(name: string, attributes: Record<string, string>) {
      const contact = await call<{ source_id: string }>('/contacts', { name, custom_attributes: attributes })
      return contact.source_id
    },

    async messages(contact: string): Promise<SupportMessage[]> {
      const list = await conversations(contact)
      const messages = await Promise.all(list.map((c) => call<RawMessage[]>(`/contacts/${contact}/conversations/${c.id}/messages`)))
      return messages.flat()
        .filter((m) => !m.private && m.content && (m.message_type === INCOMING || m.message_type === OUTGOING))
        .map((m) => {
          const fromTeam = m.message_type === OUTGOING
          return { id: m.id, text: m.content!, fromTeam, author: fromTeam ? m.sender?.available_name || m.sender?.name || null : null, at: m.created_at }
        })
        .sort((a, b) => a.at - b.at || a.id - b.id)
    },

    /** Into the open conversation; a new one after support closed the last. */
    async send(contact: string, text: string) {
      const open = (await conversations(contact)).filter((c) => c.status !== 'resolved').sort((a, b) => b.id - a.id)[0]
      const conversation = open ?? await call<Conversation>(`/contacts/${contact}/conversations`, {})
      await call(`/contacts/${contact}/conversations/${conversation.id}/messages`, { content: text })
    },
  }
}
