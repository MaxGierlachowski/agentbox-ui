// The team of the box (agentbox: docs/plan/v1-interfaces.md, "People and rights"): the types of `members/*` that
// Settings → Team reads and changes. Who is asking and what they may do is in me.ts.
import type { PersonColor, Right } from '../../../shared/rights.ts'
import type { Me, Team } from './me'

export type TeamPerson = Omit<Me, 'team'> & {
  status: 'active' | 'suspended'
  /** Cloud people: role or rights were set on the box, the Cloud team no longer changes them. */
  setHere: boolean
  devices: number
  lastSeenAt: string | null
  createdAt: string
}
export type DirectoryEntry = { id: string; name: string; color: PersonColor; gone: boolean }
/** `name` is null for the fixed roles (shared/rights.ts), `used` counts people and open invitations. */
export type TeamRole = { id: string; name: string | null; fixed: boolean; rights: Right[]; used: number }
export type Invite = {
  id: string; name: string; email: string | null; role: string; roleName: string | null; projects: string[] | null
  invitedBy: string; createdAt: string; expiresAt: string; expired: boolean
}
/** The only answer that holds the links, once. `lanLink`: for a browser in the same network. */
export type InviteLink = { invite: Invite; link: string; lanLink: string | null }
export type ActivityEntry = { id: string; at: string; by: { kind: 'person' | 'ace' | 'system'; id: string | null; name: string }; action: string; target: string | null }
export type Activity = { entries: ActivityEntry[]; next: string | null }
/** Signing in from outside the own network (`signin/*`): the owner's domain that leads to the box. */
export type Door = { domain: string | null; targets: { lan: string | null; local: string }; key: { createdAt: string } | null }
export type DoorResult = 'ok' | 'name' | 'unreachable' | 'certificate' | 'other'
/** What the sign in service on another server needs; the box shows the key once. */
export type ServiceKey = { key: string; endpointId: string; relay: { url: string; token?: string } | null }

export type MailServer = { host: string; port: 465 | 587; user: string; from: string }
export type MailState = MailServer & { passwordSet: boolean }
export type PersonChanges = { id: string; role?: string; rights?: Right[] | null; projects?: string[] | null; asInCloud?: true }
export type { Team }
