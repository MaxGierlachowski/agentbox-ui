// Ideas for the first task from what the owner brought along: one per repo, each for its own project.
// No platform imports, tested in app/test/first-tasks.test.ts.
import type { Project } from '@shared/types'

export type Idea = { text: string; project: string }
type Translate = (german: string, vars?: Record<string, string | number>) => string

/** The repo ("team/app") a project was cloned from: the box keeps repos in ~/work/<host>/<owner>/<repo>. */
export const repoOf = (p: Pick<Project, 'folder'>) => p.folder?.match(/\/work\/[^/]+\.[^/]+\/(.+\/.+)$/)?.[1]

const REPO_IDEAS = [
  'Finde in {name} einen kleinen Fehler, der sich lohnt, und zeig ihn mir, bevor du ihn behebst.',
  'Schau dir {name} an und erkläre in einfachen Worten, wie es aufgebaut ist und was riskant aussieht.',
  'Such in {name} nach alten Paketen mit bekannten Sicherheitslücken.',
  'Schreib in {name} einen Test für den wichtigsten Ablauf, der noch keinen hat.',
]
const MOST = 4

/** At most one idea per repo and four together; `general` (they need no repo) fill up, at least one of them stays. */
export function ideasFor(projects: Project[], general: Idea[], t: Translate): Idea[] {
  const repos = projects.filter(repoOf).slice(0, general.length ? MOST - 1 : MOST)
  return [...repos.map((p, i) => ({ text: t(REPO_IDEAS[i], { name: p.name }), project: p.id })), ...general].slice(0, MOST)
}
