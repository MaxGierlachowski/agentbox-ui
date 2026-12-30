// Projects and labels in the demo (ADR 0038, /demo?places=1): Default and two projects, labels in "Bunny Zip"
// (Frontend with a bot), two cards moved there, one with a label. The same routes as the backend, in memory.
import { DEFAULT_PROJECT, type Label, type LabelColor, type Places, type Project, type Session } from '@shared/types'
import { lang } from './i18n'

type Res = { status: number; body: unknown }
type Host = { sessions: Map<string, Session>; update: (id: string, patch: Partial<Session>) => void; emit: (event: string, data: unknown) => void }

const L = (en: string, de: string) => (lang === 'de' ? de : en)

export class DemoPlaces {
  private places: Places
  private next = 1

  constructor(private host: Host) {
    const label = (id: string, name: string, color: LabelColor, profile: string | null): Label => ({ id, project: 'demo-p-bunny', name, color, profile, createdAt: this.next++ })
    this.places = {
      supported: true,
      projects: [
        { id: DEFAULT_PROJECT, name: 'Default', color: null, folder: null, folders: [] },
        { id: 'demo-p-bunny', name: 'Bunny Zip', color: null, folder: '/home/dev/work/github.com/acme-studio/bunny-zip', folders: ['/home/dev/work/github.com/acme-studio/bunny-zip'] },
        { id: 'demo-p-carrot', name: 'Carrot Tracker', color: null, folder: '/home/dev/work/github.com/acme-studio/carrot-tracker', folders: ['/home/dev/work/github.com/acme-studio/carrot-tracker'] },
      ],
      labels: [label('demo-l-frontend', 'Frontend', 'blue', 'frontend'), label('demo-l-backend', 'Backend', 'green', null)],
      profiles: ['frontend', 'backend', 'research'],
      handoff: { status: 'ok' },
    }
    for (const s of host.sessions.values()) if (!s.quick) s.project = DEFAULT_PROJECT
    const move = (id: string, label?: string) => { const s = host.sessions.get(id); if (s) Object.assign(s, { project: 'demo-p-bunny', ...(label ? { label } : {}) }) }
    move('demo-site', 'demo-l-frontend')
    move('demo-logs')
  }

  private changed(): Res {
    this.host.emit('places', this.places)
    return { status: 200, body: this.places }
  }

  labelName = (id: string) => this.places.labels.find((l) => l.id === id)?.name ?? null

  /** The new chat's project and label (POST /api/sessions). */
  forNew(body: Record<string, unknown>): Partial<Session> {
    const project = typeof body.project === 'string' ? body.project : DEFAULT_PROJECT
    const label = typeof body.label === 'string' && this.places.labels.some((l) => l.id === body.label && l.project === project) ? body.label : undefined
    return { project, label }
  }

  handle(p: string, method: string, body: Record<string, unknown>, params: URLSearchParams): Res | null {
    const pl = this.places
    let m: RegExpMatchArray | null
    if (p === '/api/projects' && method === 'GET') return { status: 200, body: pl }
    if (p === '/api/projects' && method === 'POST') {
      const name = String(body.name || '').trim()
      if (!name || pl.projects.some((x) => x.name.toLowerCase() === name.toLowerCase())) return { status: 400, body: { error: L('a project with this name exists', 'Ein Projekt mit diesem Namen gibt es schon') } }
      const folder = String(body.folder || `~/projects/${name.toLowerCase().replace(/\s+/g, '-')}`)
      const project = { id: `demo-p-${this.next++}`, name, color: null, folder, folders: [folder] }
      pl.projects = [...pl.projects, project]
      this.changed()
      return { status: 200, body: { project, ...pl } }
    }
    if ((m = p.match(/^\/api\/projects\/([^/]+)\/join$/))) {
      const [id, other] = [decodeURIComponent(m[1]), String(body.project)]
      const added = pl.projects.find((x) => x.id === other)?.folders ?? []
      pl.projects = pl.projects.filter((x) => x.id !== other).map((x) => (x.id === id ? { ...x, folders: [...(x.folders ?? []), ...added] } : x))
      pl.labels = pl.labels.map((l) => (l.project === other ? { ...l, project: id } : l))
      for (const s of this.host.sessions.values()) if (s.project === other) this.host.update(s.id, { project: id })
      return this.changed()
    }
    if ((m = p.match(/^\/api\/projects\/([^/]+)\/split$/))) {
      const [id, folder] = [decodeURIComponent(m[1]), String(body.folder)]
      const left = (x: Project) => { const folders = x.folders!.filter((f) => f !== folder); return { ...x, folder: folders[0], folders } }
      pl.projects = [...pl.projects.map((x) => (x.id === id ? left(x) : x)), { id: `demo-p-${this.next++}`, name: folder.split('/').pop()!, color: null, folder, folders: [folder] }]
      return this.changed()
    }
    if ((m = p.match(/^\/api\/projects\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1])
      if (method === 'PATCH') pl.projects = pl.projects.map((x) => (x.id === id ? { ...x, name: String(body.name || x.name) } : x))
      if (method === 'DELETE') {
        pl.projects = pl.projects.filter((x) => x.id !== id)
        for (const s of this.host.sessions.values()) if (s.project === id) this.host.update(s.id, { project: DEFAULT_PROJECT })
      }
      return this.changed()
    }
    if (p === '/api/labels' && method === 'POST') {
      const label: Label = { id: `demo-l-${this.next++}`, project: String(body.project), name: String(body.name || '').trim(), color: (body.color as LabelColor) || 'gray', profile: (body.profile as string) || null, createdAt: this.next }
      if (!label.name || pl.labels.some((l) => l.project === label.project && l.name.toLowerCase() === label.name.toLowerCase())) return { status: 400, body: { error: L('a label with this name exists in the project', 'Ein Label mit diesem Namen gibt es im Projekt schon') } }
      pl.labels = [...pl.labels, label]
      this.changed()
      return { status: 200, body: { label, ...pl } }
    }
    if ((m = p.match(/^\/api\/labels\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1])
      if (method === 'PATCH') pl.labels = pl.labels.map((l) => (l.id === id ? { ...l, ...(body as Partial<Label>), id } : l))
      if (method === 'DELETE') {
        pl.labels = pl.labels.filter((l) => l.id !== id)
        for (const s of this.host.sessions.values()) if (s.label === id) this.host.update(s.id, { label: undefined })
      }
      return this.changed()
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/label$/)) && method === 'PUT') {
      const id = decodeURIComponent(m[1])
      this.host.update(id, { label: typeof body.label === 'string' && body.label ? body.label : undefined })
      return { status: 200, body: { session: this.host.sessions.get(id) } }
    }
    if (p === '/api/sessions' && method === 'GET') {
      const project = params.get('project') || DEFAULT_PROJECT
      const sessions = [...this.host.sessions.values()].filter((s) => !s.quick && !s.archivedAt && (s.project ?? DEFAULT_PROJECT) === project)
      return { status: 200, body: { sessions, archivedCount: 0, gateway: true } }
    }
    return null
  }
}
