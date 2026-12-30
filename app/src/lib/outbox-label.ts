// Which label an outbox entry (user message not yet landed in Hermes' own transcript) shows under the
// bubble in MessageView.tsx. Extracted so the label choice has a plain unit test, independent of the
// native component tree.

export const OUTBOX_LABEL: Record<string, string> = {
  sending: 'wird gesendet …',
  waiting: 'wartet · läuft nach dem aktuellen Turn',
  queued: 'wartet · läuft nach dem aktuellen Turn',
  started: 'wird übernommen …',
  lost: 'von Ace nicht bearbeitet',
  failed: 'nicht zugestellt',
  // a session.steer call that itself timed out server-side (server.mjs sendPrompt): neither confirmed
  // delivered nor lost, resolved later once Hermes' transcript shows what actually happened.
  unknown: 'ungewiss · wird mit dem Verlauf abgeglichen',
}

// mode 'steered' (gateway session.steer, joins the running turn): overrides the waiting-status label above,
// it does not wait for the current turn to end. Only while the message is actually still in flight —
// once Hermes reports it lost or failed, the lost/retry label must win, or the UI keeps claiming a steered
// message is "being read in the running step" when it never arrived.
export const STEERED_LABEL = 'gesendet · wird im laufenden Schritt gelesen'

export const NOT_CONNECTED = 'Der KI-Account für dieses Modell ist nicht verbunden. Verbinde ihn in den Einstellungen oder starte einen neuen Chat mit einem anderen Modell.'

export type OutboxLike = { mode?: string | null; status: string; reason?: { code: string; text: string } }

/** Why the message was not worked on, or null: sending it again to a model without an account fails again. */
export function outboxReason(o: OutboxLike): string | null {
  if (o.status !== 'lost' || !o.reason) return null
  return o.reason.code === 'auth' ? NOT_CONNECTED : o.reason.text || null
}

export function outboxLabel(o: OutboxLike): string {
  const lostOrFailed = o.status === 'lost' || o.status === 'failed'
  if (o.mode === 'steered' && !lostOrFailed) return STEERED_LABEL
  return OUTBOX_LABEL[o.status] || o.status
}
