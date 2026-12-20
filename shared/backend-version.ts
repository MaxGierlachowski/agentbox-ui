// Is the backend older than this app? An app updated to 0.17.0 talking to a box that still runs 0.12.1
// gets none of the new backend features (BackendVersionHint shows it). No platform imports: unit-tested.

/** How the backend is installed, and so how it is updated (sent in the event stream's hello). */
export type Install = 'agentbox' | 'git' | 'other'

const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number)

/** True when `backend` is older than `app` (x.y.z). A backend that names no version predates 0.17.1: older. */
export function backendBehind(app: string, backend: string | undefined): boolean {
  if (!backend) return true
  const a = parts(app)
  const b = parts(backend)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] < a[i]
  return false
}

/** The command that updates the backend, by how it is installed; null: install the new release instead. */
export const UPDATE_COMMAND: Record<Install, string | null> = {
  agentbox: 'curl -fsSL https://maxgierlachowski.github.io/agentbox/install.sh | sudo AGENTBOX_UP=1 sh',
  git: 'agentbox-ui update',
  other: null,
}

export const RELEASES_URL = 'https://github.com/MaxGierlachowski/agentbox-ui/releases/latest'
