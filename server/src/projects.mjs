// Projects (ADR 0038): the board's top-level split. A project is a Hermes Project of the served profile: a name
// and a folder. A chat started in a project runs in its folder (session.create `cwd`), and Hermes maps a session
// to a project by that folder (projects_db.project_for_path: equal or below, the longest folder wins). Every
// project shares the profile's SOUL and memory. `default` is the implicit project for everything else.
//
// Reads come from $HERMES_HOME/projects.db (read-only, like state.db); writes go through the gateway
// (projects.create / update / archive / add_folder / remove_folder). A project can hold several folders, usually
// repositories that belong together (ADR 0051); its chats start in the first one. A Hermes without projects (no projects.db, the methods unknown) has only
// `default`.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_PROJECT = 'default';
const NAME_MAX = 60;

export class ProjectError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const normalize = (p) => path.resolve(String(p || '')).replace(/[/\\]+$/, '') || '/';
const within = (target, folder) => target === folder || target.startsWith(`${folder}/`);
const slugOf = (name) => String(name).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 64) || 'project';

export class Projects {
  /** @param {{ home: string, call: (method: string, params: object) => Promise<any>, root?: string }} opts  root: where new project folders go */
  constructor({ home, call, root = path.join(os.homedir(), 'projects') }) {
    this.file = path.join(home, 'projects.db');
    this.call = call;
    this.root = root;
    this.cache = { mtime: -1, list: [] };
  }

  /** The active projects, oldest first: { id, name, slug, color, folder, folders }. Read again when the file changed. */
  list() {
    const stat = (f) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs || 0;
    const mtime = stat(this.file) && stat(this.file) + stat(`${this.file}-wal`);
    if (!mtime) return [];
    if (mtime === this.cache.mtime) return this.cache.list;
    let db;
    try {
      db = new DatabaseSync(this.file, { readOnly: true });
      const rows = db.prepare('SELECT id, slug, name, color, primary_path FROM projects WHERE archived = 0 ORDER BY created_at, id').all();
      const folders = db.prepare('SELECT project_id, path FROM project_folders ORDER BY is_primary DESC, added_at').all();
      const list = rows.map((r) => {
        const own = folders.filter((f) => f.project_id === r.id).map((f) => normalize(f.path));
        return { id: r.id, name: r.name, slug: r.slug, color: r.color || null, folder: r.primary_path ? normalize(r.primary_path) : own[0] || null, folders: own };
      });
      this.cache = { mtime, list };
      return list;
    } catch {
      return this.cache.list;
    } finally {
      db?.close();
    }
  }

  get(id) { return this.list().find((p) => p.id === id) || null; }

  /**
   * The project a tool names, by id or by its exact name (upper and lower case alike). Never a guess: unknown, or a
   * name two projects share, is an error that lists the projects there are.
   */
  resolve(input) {
    const want = String(input ?? '').trim().toLowerCase();
    const all = [{ id: DEFAULT_PROJECT, name: 'Default', folder: null }, ...this.list()];
    const listed = all.map((p) => `${p.name} (${p.id})`).join(', ');
    const byId = all.filter((p) => p.id.toLowerCase() === want);
    const hits = byId.length ? byId : all.filter((p) => p.name.toLowerCase() === want);
    if (!want || !hits.length) throw new ProjectError(`no project "${String(input ?? '').trim().slice(0, 80)}". Projects: ${listed}`, 404);
    if (hits.length > 1) throw new ProjectError(`"${String(input).trim()}" is the name of several projects, use the id. Projects: ${listed}`, 400);
    return hits[0];
  }

  /** The project a working directory belongs to (the innermost folder wins), else `default`. */
  forPath(cwd) {
    if (!cwd) return DEFAULT_PROJECT;
    const target = normalize(cwd);
    let best = null;
    for (const p of this.list()) {
      for (const f of p.folders) if (within(target, f) && (!best || f.length > best.len)) best = { id: p.id, len: f.length };
    }
    return best ? best.id : DEFAULT_PROJECT;
  }

  /** The SQL filter for one project's sessions: their folders, or (default) none of the folders. */
  filter(id) {
    if (id === DEFAULT_PROJECT) return { notIn: this.list().flatMap((p) => p.folders) };
    // An unknown project (archived meanwhile, the client still on it) has no cards: the client goes back to default.
    return { in: this.get(id)?.folders || [] };
  }

  /** The same for several projects: a first cut, the card's own project decides. */
  filterAll(ids) {
    if (ids.includes(DEFAULT_PROJECT)) return { notIn: this.list().filter((p) => !ids.includes(p.id)).flatMap((p) => p.folders) };
    return { in: this.list().filter((p) => ids.includes(p.id)).flatMap((p) => p.folders) };
  }

  /** Where a chat of this project starts (null: the default working directory). */
  cwdFor(id) {
    if (!id || id === DEFAULT_PROJECT) return null;
    const p = this.get(id);
    if (!p) throw new ProjectError('unknown project', 404);
    return p.folder;
  }

  async create({ name, folder } = {}) {
    const n = String(name || '').trim();
    if (!n || n.length > NAME_MAX) throw new ProjectError(`name: 1 to ${NAME_MAX} characters`);
    if (this.list().some((p) => p.name.toLowerCase() === n.toLowerCase())) throw new ProjectError('a project with this name exists');
    const given = String(folder || '').trim().replace(/^~(?=\/|$)/, os.homedir());
    if (given && !path.isAbsolute(given)) throw new ProjectError('folder: an absolute path');
    const dir = given ? normalize(given) : path.join(this.root, slugOf(n));
    if (this.list().some((p) => p.folders.includes(dir))) throw new ProjectError('another project uses this folder');
    fs.mkdirSync(dir, { recursive: true });
    const r = await this.gateway('projects.create', { name: n, folders: [dir], primary_path: dir });
    this.cache.mtime = -1;
    return r.project?.id ? (this.get(r.project.id) || { id: r.project.id, name: n, slug: r.project.slug, color: null, folder: dir, folders: [dir] }) : null;
  }

  async rename(id, name) {
    const n = String(name || '').trim();
    if (!n || n.length > NAME_MAX) throw new ProjectError(`name: 1 to ${NAME_MAX} characters`);
    if (!this.get(id)) throw new ProjectError('unknown project', 404);
    await this.gateway('projects.update', { id, name: n });
    this.cache.mtime = -1;
    return this.get(id);
  }

  /** Archived in Hermes (restorable there); its chats then belong to `default` again. */
  async archive(id) {
    if (!this.get(id)) throw new ProjectError('unknown project', 404);
    await this.gateway('projects.archive', { id });
    this.cache.mtime = -1;
  }

  /** Another project becomes part of this one: its folders are added here, the project itself is archived. */
  async join(id, other) {
    const from = this.get(other);
    if (!this.get(id) || !from || id === other) throw new ProjectError('unknown project', 404);
    for (const folder of from.folders) await this.gateway('projects.add_folder', { id, path: folder });
    await this.archive(other);
    return this.get(id);
  }

  /** A folder of a project becomes a project of its own again, named after the folder. */
  async split(id, folder) {
    const p = this.get(id);
    if (!p) throw new ProjectError('unknown project', 404);
    if (!p.folders.includes(folder)) throw new ProjectError('the folder is not in this project', 404);
    if (p.folders.length < 2) throw new ProjectError('the last folder stays in its project');
    await this.gateway('projects.remove_folder', { id, path: folder });
    this.cache.mtime = -1;
    return this.create({ name: this.freeName(path.basename(folder).slice(0, NAME_MAX - 4)), folder });
  }

  freeName(name) {
    const taken = new Set(this.list().map((p) => p.name.toLowerCase()));
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name} ${n}`;
    return free;
  }

  async gateway(method, params) {
    try {
      return await this.call(method, params);
    } catch (err) {
      if (err?.code === -32601) throw new ProjectError('this Agentbox version has no projects (update Agentbox)', 501);
      throw new ProjectError(err?.message || String(err), err?.status || 502);
    }
  }
}

/**
 * What the assistant is told in front of a chat's message when the project has several folders: which ones, and
 * that the task decides where to work. The thread does not show it (src/user-markers.mjs).
 */
export function projectNote({ name, folders }, cwd) {
  const at = normalize(cwd);
  const list = folders.map((f) => `- ${f}${within(at, f) ? ' (this chat started here)' : ''}`).join('\n');
  return `[Agentbox UI: project "${name.replace(/["\n]/g, ' ')}", ${folders.length} folders]
This chat belongs to a project with several folders, usually one repository each:
${list}
Find out from the task which of them it is about, one or several, and work there, not only where the chat started. A coding agent gets the folder it should work in. Commit in each repository on its own.
[/Agentbox UI context]
`;
}
