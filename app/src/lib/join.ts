// Joining the team of an agentbox with an invitation, and choosing a new password with a link from an admin. The link
// carries a one-time key: the app connects with it, says what this device's own id is, and from then on connects with
// that (agentbox ADR 0025). The link is a way in, so it stays in memory and never becomes part of an address.
import { parsePairingLink } from '@shared/pairing'
import { askWithKey } from './connection'
import type { Connection, Device } from './signin'

export type Offer = { kind: 'invite' | 'password'; team: string; name: string; email: string | null; invitedBy: string | null; expiresAt: string }
export type JoinReason = 'expired' | 'used' | 'revoked' | 'renewed' | 'unknown' | 'wait' | 'taken' | 'other_person' | 'form' | 'failed'
export class JoinError extends Error {
  readonly reason: JoinReason
  constructor(reason: JoinReason) { super(reason); this.reason = reason }
}

let held = ''
/** Keeps an invitation for the page that opens next. False: this is a pairing link, or none at all. */
export function holdInvitation(link: string) {
  if (!parsePairingLink(link)?.invite) return false
  held = link
  return true
}
export const heldInvitation = () => parsePairingLink(held)
export const dropInvitation = () => { held = '' }

async function ask<T>(path: string, more: Record<string, unknown> = {}): Promise<T> {
  const link = heldInvitation()
  if (!link?.invite) throw new JoinError('unknown')
  const { status, body } = await askWithKey(link, link.invite.key, path, { code: link.invite.code, ...more })
  if (status < 300) return body as T
  const { reason } = body as { reason?: JoinReason }
  throw new JoinError(reason ?? (status === 429 ? 'wait' : status === 409 ? 'taken' : status === 400 ? 'form' : status === 404 ? 'unknown' : 'failed'))
}

export const lookAtInvitation = () => ask<Offer>('/api/join/look')
export const redeemInvitation = (input: { name: string; login: string; password: string; device: Device }) =>
  ask<{ person: { id: string; name: string }; server?: string | null }>('/api/join/redeem', input)
export const setNewPassword = (password: string) => ask<unknown>('/api/join/password', { password })

/** The box behind the invitation, for connecting with this device's own id. */
export function invitingBox(team: string): Connection {
  const { endpointId, base = '', relayUrl, relayToken } = heldInvitation()!
  return { name: team, endpointId, base, relay: relayUrl ? { url: relayUrl, ...(relayToken && { token: relayToken }) } : null }
}
