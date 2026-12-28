// The repositories on their way to the box. The owner may go on meanwhile, so this is kept outside of the step.
import { useSyncExternalStore } from 'react'
import { boxGet, boxPost, type Run } from './box-api'
import { loadSetup } from './box-setup'
import { loadPlaces } from './store'

type State = 'waiting' | 'running' | 'done' | 'failed'
/** Repositories that belong together: they become one project, the first is where its chats start. */
export type RepoGroup = { name: string; repos: string[] }
export type Clone = { repos: { url: string; name: string; state: State }[]; projects: RepoGroup[]; running: boolean }
let clone: Clone | null = null
const listeners = new Set<() => void>()
const set = (next: Clone | null) => { clone = next; listeners.forEach((l) => l()) }
export const useClone = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => clone)
/** The names of those that are still on their way. */
export const cloning = () => (clone?.running ? clone.repos.filter((r) => r.state === 'waiting' || r.state === 'running').map((r) => r.name) : [])
export const forgetClone = () => set(null)
export const arrived = (c: Clone) => c.repos.filter((r) => r.state === 'done').length

/** "git@github.com:team/app.git" → "team/app" */
export const repoName = (url: string) => url.replace(/^.*[:/]([^/]+\/[^/]+?)(\.git)?$/, '$1')

export async function startClone(urls: string[], projects: RepoGroup[] = []) {
  const { id } = await boxPost<Run>('repos/clone', { repos: urls, ...(projects.length ? { projects } : {}) })
  set({ repos: urls.map((url) => ({ url, name: repoName(url), state: 'waiting' })), projects, running: true })
  const timer = setInterval(async () => {
    const run = await boxGet<Run>('runs/get', { id }).catch(() => null)
    if (!run || !clone?.running) return
    const running = run.status === 'running'
    // A box that does not name its steps says at the end only whether all of them arrived.
    const rest: State = running ? 'waiting' : run.status === 'succeeded' ? 'done' : 'failed'
    const repos = clone.repos.map((r) => ({ ...r, state: run.steps?.find((s) => s.name === r.name)?.state ?? rest }))
    if (!running) {
      clearInterval(timer)
      // They are projects of the board now, also when only some of them arrived.
      await Promise.all([loadPlaces(), loadSetup()])
    }
    set({ ...clone, repos, running })
  }, 1000)
}
