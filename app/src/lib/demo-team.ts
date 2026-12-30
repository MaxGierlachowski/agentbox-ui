// The demo's team (/demo?backend=…&team=1, `team=cloud`: a box of Agentbox Cloud, &as=admin|member|viewer: somebody
// else than the owner). Answers `members/*` with the rules of the box, kept in memory. Cards and messages of these
// people are not here.
import { can, completeRights, FIXED_ROLES, isFixedRole, mayGive, mayManage, MISSING_RIGHT, MISSING_RIGHT_TEXT, type Actor, type PersonColor, type Right } from '@shared/rights'
import { DEFAULT_PROJECT } from '@shared/types'
import type { BoxDevice } from './box-api'
import { lang } from './i18n'
import type { Me } from './me'
import type { ActivityEntry, Door, DirectoryEntry, Invite, InviteLink, MailState, PersonChanges, Team, TeamPerson, TeamRole } from './team'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const HOUR = 3_600_000
const DAY = 24 * HOUR
const at = (ms: number) => new Date(Date.now() + ms).toISOString()

type Person = Omit<TeamPerson, 'roleName' | 'adjusted' | 'rights' | 'devices' | 'status'> & { own: Right[] | null; status: TeamPerson['status'] | 'removed'; password: string | null }
type Refusal = { error: string }
type Reply = { status: number; body: unknown }

/** Who the demo is, by the name of the role in the address. */
const AS: Record<string, string> = { owner: 'person_mara', admin: 'person_diana', member: 'person_jonas', viewer: 'person_mia' }
/** Everybody on the box may ask for these. */
const FOR_ALL = ['me', 'updateMe', 'setPassword', 'directory', 'team']

const person = (id: string, name: string, color: PersonColor, role: string, more: Partial<Person> = {}): Person => ({
  id: `person_${id}`, name, color, role, email: `${id}@example.com`, username: null, own: null, projects: null, status: 'active',
  source: 'box', setHere: false, hasPassword: true, password: 'demo password', lastSeenAt: at(-3 * HOUR), createdAt: at(-40 * DAY), ...more,
})
const device = (id: string, name: string, seen: number, confirmed = true): BoxDevice => ({ id, name, createdAt: at(-30 * DAY), lastSeenAt: at(-seen), confirmed })

export class DemoTeam {
  private name = 'Studio Mara'
  private people: Person[]
  private roles = [{ id: 'role_support', name: 'Support', rights: completeRights(['cards.create', 'cards.write', 'files.view']) }]
  private door: Door = { domain: null, targets: { lan: 'https://192.168.1.50:8443', local: 'http://127.0.0.1:8080' }, key: null }
  private invites: (Omit<Invite, 'roleName' | 'expired'>)[] = [
    { id: 'invite_tom', name: 'Tom', email: 'tom@example.com', role: 'member', projects: null, invitedBy: 'Mara', createdAt: at(-DAY), expiresAt: at(6 * DAY) },
    { id: 'invite_eva', name: 'Eva', email: null, role: 'viewer', projects: null, invitedBy: 'Diana', createdAt: at(-9 * DAY), expiresAt: at(-2 * DAY) },
  ]
  private devices: Record<string, BoxDevice[]> = {
    person_diana: [device('diana-phone', 'iPhone', 5 * 60_000), device('diana-laptop', 'MacBook', 2 * DAY, false)],
    person_jonas: [device('jonas-phone', 'Pixel 8', 26 * HOUR)],
  }
  private activity: ActivityEntry[]
  private mail: MailState | null = null
  private count = 0
  private meId: string

  constructor(as: string, readonly cloud: boolean) {
    this.meId = AS[as] ?? AS.owner
    const fromCloud = cloud ? { source: 'cloud' as const, hasPassword: false, password: null } : {}
    this.people = [
      person('mara', 'Mara', 'violet', 'owner', { lastSeenAt: at(0), createdAt: at(-90 * DAY), ...fromCloud }),
      person('diana', 'Diana', 'teal', 'admin', { lastSeenAt: at(-5 * 60_000), ...fromCloud }),
      person('jonas', 'Jonas', 'amber', 'member', { projects: [DEFAULT_PROJECT, 'demo-p-bunny'], lastSeenAt: at(-26 * HOUR), ...fromCloud, setHere: cloud }),
      person('mia', 'Mia', 'pink', 'viewer', { email: null, username: 'mia', lastSeenAt: at(-6 * DAY) }),
      person('noah', 'Noah', 'green', 'role_support', { own: completeRights(['cards.write', 'files.view']), status: 'suspended', lastSeenAt: at(-20 * DAY) }),
      person('lea', 'Lea', 'orange', 'member', { status: 'removed' }),
    ]
    const by = (id: string) => ({ kind: 'person' as const, id: `person_${id}`, name: this.people.find((p) => p.id === `person_${id}`)!.name })
    const ace = { kind: 'ace' as const, id: null, name: 'Ace' }
    const box = { kind: 'system' as const, id: null, name: 'Agentbox' }
    const past: [ActivityEntry['by'], string, string | null, number][] = [
      [by('diana'), 'toolkit/apply', 'Linear', 2 * HOUR],
      [by('jonas'), 'auth/login', null, 3 * HOUR],
      [by('mara'), 'members/invite', 'Tom', DAY],
      [by('diana'), 'members/update', 'Jonas', DAY + HOUR],
      [ace, 'workflows/start', L('Morning overview', 'Morgenüberblick'), 2 * DAY],
      [by('mara'), 'members/suspend', 'Noah', 3 * DAY],
      [box, 'system/updateStart', '0.1.0-rc.6', 4 * DAY],
      [by('diana'), 'repos/clone', 'mara/webshop', 5 * DAY],
      [by('mara'), 'members/remove', 'Lea', 8 * DAY],
      [by('lea'), 'soul/saveRules', null, 9 * DAY],
      [by('mara'), 'ai/setHermesModel', 'claude-opus-5-6', 12 * DAY],
      [by('mia'), 'join/redeem', null, 20 * DAY],
    ]
    this.activity = past.map(([who, action, target, ago], i) => ({ id: `past-${i}`, at: at(-ago), by: who, action, target }))
  }

  /** Who the demo is right now, as the box tells agentbox-ui. */
  actor(): Actor {
    const { id, name, color, role, rights, projects } = this.show(this.find(this.meId)!)
    return { id, name, color, role, rights, projects, device: null }
  }
  directory = (): DirectoryEntry[] => this.people.map(({ id, name, color, status }) => ({ id, name, color, gone: status === 'removed' }))

  /** `members/*`, and `devices/list` of somebody else; null for every other route. */
  handle(path: string, body: Record<string, unknown> | null, params: URLSearchParams): Reply | null {
    const input = ((body?.json ?? JSON.parse(params.get('data') ?? '{}').json) || {}) as Record<string, unknown>
    const [area, route] = path.replace('/api/box/', '').split('/')
    if (area === 'devices' && route === 'revoke') return this.revoke(String(input.id))
    if (area === 'relay' && route === 'settings' && this.cloud) return { status: 200, body: { json: { managed: true, url: null, hasToken: false, state: 'connected' } } }
    if (area === 'signin') return this.signIn(route, input)
    if (area !== 'members' && !(area === 'devices' && route === 'list' && input.person)) return null
    if (!this.allowed(area === 'devices' ? 'list' : route)) return { status: 409, body: { json: { code: MISSING_RIGHT, message: MISSING_RIGHT_TEXT } } }
    const answer = area === 'devices' ? this.devices[String(input.person)] ?? [] : this.answer(route, input)
    if (answer === undefined) return { status: 404, body: { json: { code: 'NOT_FOUND', message: 'Not found' } } }
    if (answer && typeof answer === 'object' && 'error' in answer) return { status: 400, body: { json: { code: 'BAD_REQUEST', message: answer.error } } }
    return { status: 200, body: { json: answer } }
  }

  private allowed(route: string) {
    if (FOR_ALL.includes(route)) return true
    const { role, rights } = this.actor()
    if (route === 'transfer') return role === 'owner'
    return can({ rights }, route === 'activity' ? 'activity.view' : 'members.manage')
  }

  /** `signin/*`: the start of the domain chooses what the check finds, such as certificate.example.com. */
  private signIn(route: string, input: Record<string, unknown>): Reply {
    if (!can(this.actor(), 'box.manage')) return { status: 409, body: { json: { code: MISSING_RIGHT, message: MISSING_RIGHT_TEXT } } }
    if (route === 'saveDoor') this.door.domain = input.domain as string | null
    if (route === 'makeKey') this.door.key = { createdAt: at(0) }
    if (route === 'removeKey') this.door.key = null
    const result = (['name', 'unreachable', 'certificate', 'other'] as const).find((x) => this.door.domain?.startsWith(`${x}.`)) ?? 'ok'
    const json = route === 'checkDoor' ? { result, message: result } : route === 'makeKey' ? { key: '0e'.repeat(32), endpointId: 'd0'.repeat(32), relay: { url: 'https://relay.example.com', token: 'demo-relay-key' } } : { ...this.door }
    return { status: 200, body: { json } }
  }

  private revoke(id: string): Reply | null {
    const owner = Object.keys(this.devices).find((p) => this.devices[p].some((d) => d.id === id))
    if (!owner) return null
    this.devices[owner] = this.devices[owner].filter((d) => d.id !== id)
    return { status: 200, body: { json: { ok: true } } }
  }

  private find = (id: unknown) => this.people.find((p) => p.id === id && p.status !== 'removed')
  private roleName = (role: string) => this.roles.find((r) => r.id === role)?.name ?? null
  private rightsOf = (role: string): readonly Right[] => (isFixedRole(role) ? FIXED_ROLES[role] : this.roles.find((r) => r.id === role)?.rights ?? [])
  private show({ own, password: _, status, ...p }: Person): TeamPerson {
    return { ...p, status: status === 'suspended' ? 'suspended' : 'active', roleName: this.roleName(p.role), adjusted: !!own, rights: completeRights(own ?? this.rightsOf(p.role)), devices: this.devices[p.id]?.length ?? 0 }
  }
  private me(): Me {
    const { status: _s, setHere: _h, devices: _d, lastSeenAt: _l, createdAt: _c, ...rest } = this.show(this.find(this.meId)!)
    return { ...rest, team: this.showTeam(), device: null }
  }
  private showInvite = (i: Omit<Invite, 'roleName' | 'expired'>): Invite => ({ ...i, roleName: this.roleName(i.role), expired: Date.parse(i.expiresAt) < Date.now() })
  private showTeam = (): Team => ({
    name: this.name, people: this.people.filter((p) => p.status === 'active').length,
    cloud: this.cloud ? { access: 'https://app.example.com/from-box?box=demo&to=access', syncedAt: at(-60_000) } : null,
  })
  private usersOf = (role: string) => [...this.people.filter((p) => p.status !== 'removed' && p.role === role), ...this.invites.filter((i) => i.role === role)]
  private showRole = (id: string): TeamRole => ({ id, name: this.roleName(id), fixed: isFixedRole(id), rights: completeRights(this.rightsOf(id)), used: this.usersOf(id).length })
  private log(action: string, target: string | null) {
    const { id, name } = this.actor()
    this.activity.unshift({ id: `now-${++this.count}`, at: at(0), by: { kind: 'person', id, name }, action: `members/${action}`, target })
  }
  private link(i: Omit<Invite, 'roleName' | 'expired'>): InviteLink {
    const code = `demo${++this.count}`
    return { invite: this.showInvite(i), link: `https://app.example.com/#iroh=demo&base=/hermes&invite=${code}&key=demo`, lanLink: `https://192.168.1.50:8443/join/#invite=${code}` }
  }

  private answer(route: string, input: Record<string, unknown>): unknown {
    const me = this.actor()
    const mine = this.find(this.meId)!
    const refuse = (error: string): Refusal => ({ error })
    const gives = (role: string, rights: readonly Right[], projects: string[] | null) => role !== 'owner' && mayGive(me, { rights, projects })
    const tooMuch = refuse('You cannot give rights or projects that you do not have.')
    const managed = () => { const p = this.find(input.id); return p && mayManage(me, this.show(p)) ? p : null }
    const notYours = refuse('You cannot change this person.')
    const invite = this.invites.find((i) => i.id === input.id)
    const ok = { ok: true }

    switch (route) {
      case 'me': return this.me()
      case 'updateMe': {
        const next = { ...mine, ...input } as Person
        const others = this.people.filter((p) => p.id !== mine.id && p.status !== 'removed')
        if (next.email && others.some((p) => p.email === next.email)) return refuse('Somebody else uses this address.')
        if (next.username && others.some((p) => p.username === next.username)) return refuse('Somebody else uses this username.')
        if (mine.password && !next.email && !next.username) return refuse('Keep a mail address or a username to sign in with.')
        Object.assign(mine, input)
        return this.me()
      }
      case 'setPassword':
        if (mine.password && input.current !== mine.password) return refuse('The current password is wrong')
        Object.assign(mine, { password: input.next, hasPassword: true })
        return this.me()
      case 'directory': return this.directory()
      case 'team': return this.showTeam()
      case 'saveTeam': this.name = String(input.name); this.log(route, this.name); return this.showTeam()
      case 'list': case 'sync': return this.people.filter((p) => p.status !== 'removed').map((p) => this.show(p))
      case 'update': {
        const p = managed()
        if (!p) return notYours
        const { role, rights, projects, asInCloud } = input as PersonChanges
        if (asInCloud) Object.assign(p, { role: 'member', own: null, setHere: false })
        else {
          const next = { role: role ?? p.role, own: rights === undefined ? (role ? null : p.own) : rights && completeRights(rights), projects: projects === undefined ? p.projects : projects }
          if (!gives(next.role, next.own ?? this.rightsOf(next.role), next.projects)) return tooMuch
          Object.assign(p, next, { setHere: p.source === 'cloud' })
        }
        this.log(route, p.name)
        return this.show(p)
      }
      case 'suspend': {
        const p = managed()
        if (!p) return notYours
        p.status = input.suspended ? 'suspended' : 'active'
        this.log(input.suspended ? route : 'unsuspend', p.name)
        return this.show(p)
      }
      case 'remove': {
        const p = managed()
        if (!p) return notYours
        if (p.source === 'cloud') return refuse('Remove this person in the team of Agentbox Cloud.')
        p.status = 'removed'
        delete this.devices[p.id]
        this.log(route, p.name)
        return ok
      }
      case 'resetLink': {
        const p = managed()
        if (!p) return notYours
        this.log(route, p.name)
        const code = `demo${++this.count}`
        return { link: `https://app.example.com/#iroh=demo&base=/hermes&invite=${code}&key=demo`, lanLink: `https://192.168.1.50:8443/reset/#code=${code}`, expiresAt: at(HOUR) }
      }
      case 'transfer': {
        const p = this.find(input.id)
        if (!p || p.id === mine.id || p.status !== 'active') return refuse('Choose somebody else.')
        Object.assign(p, { role: 'owner', own: null, projects: null })
        Object.assign(mine, { role: 'admin', own: null })
        this.log(route, p.name)
        return ok
      }
      case 'invites': return this.invites.map(this.showInvite)
      case 'invite': {
        const role = String(input.role)
        const projects = input.projects as string[] | null
        if (!gives(role, this.rightsOf(role), projects)) return tooMuch
        const made = { id: `invite_${++this.count}`, name: String(input.name), email: (input.email as string) ?? null, role, projects, invitedBy: me.name, createdAt: at(0), expiresAt: at(7 * DAY) }
        this.invites.unshift(made)
        this.log(route, made.name)
        return this.link(made)
      }
      case 'inviteRenew': {
        if (!invite) return refuse('This invitation does not exist.')
        invite.expiresAt = at(7 * DAY)
        this.log(route, invite.name)
        return this.link(invite)
      }
      case 'inviteRevoke':
        if (!invite) return refuse('This invitation does not exist.')
        this.invites = this.invites.filter((i) => i !== invite)
        this.log(route, invite.name)
        return ok
      case 'inviteSend': return this.mail ? ok : refuse('Set up a mail server first.')
      case 'roles': return [...Object.keys(FIXED_ROLES), ...this.roles.map((r) => r.id)].map(this.showRole)
      case 'saveRole': {
        const rights = completeRights(input.rights as Right[])
        if (!mayGive(me, { rights, projects: me.projects })) return tooMuch
        const saved = this.roles.find((r) => r.id === input.id) ?? { id: `role_${++this.count}`, name: '', rights }
        if (!input.id) this.roles.push(saved)
        Object.assign(saved, { name: input.name, rights })
        this.log(route, saved.name)
        return this.showRole(saved.id)
      }
      case 'removeRole': {
        const users = this.usersOf(String(input.id))
        if (users.length && !input.instead) return refuse('Somebody still has this role. Choose another one for them.')
        this.log(route, this.roleName(String(input.id)))
        for (const u of users) u.role = String(input.instead)
        this.roles = this.roles.filter((r) => r.id !== input.id)
        return ok
      }
      case 'activity': {
        const { person: of, before, limit = 50 } = input as { person?: string; before?: string; limit?: number }
        const all = this.activity.filter((e) => !of || e.by.id === of)
        const from = before ? all.findIndex((e) => e.id === before) + 1 : 0
        const entries = all.slice(from, from + limit)
        return { entries, next: from + limit < all.length ? entries.at(-1)?.id ?? null : null }
      }
      case 'mail': return this.mail
      case 'saveMail': {
        const { password, ...server } = (input.server ?? {}) as MailState & { password?: string }
        this.mail = input.server ? { ...server, passwordSet: password !== undefined ? !!password : !!this.mail?.passwordSet } : null
        this.log(route, this.mail?.host ?? null)
        return this.mail
      }
      case 'testMail': return this.mail ? ok : refuse('Set up a mail server first.')
    }
    return undefined
  }
}
