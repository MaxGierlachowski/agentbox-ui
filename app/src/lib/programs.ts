// The command line programs on the box and their sign in (agentbox: programs/*, ADR 0024 and 0031). The box runs the sign in
// and tells what the program shows: a page, a code or a question. The owner's own programs (from npm, PyPI, a download or an
// install script) also have a setup of their own: what signs them in, what checks them, their settings and their secrets.
import type { LoginFlow } from './box-api'
import type { Trust } from './finder'
import { t } from './i18n'
import type { SetupProblem } from './program-setup.ts'

/** Where a program comes from. `host`: the box installed it itself (gh, glab). */
export type ProgramSource = 'npm' | 'pypi' | 'download' | 'script' | 'host'

/**
 * How the owner set up their own program. `env` is not secret (Ace and the agents start the program with it), `secrets`
 * holds names only: the values stay in the box's secret store.
 */
export type ProgramSetup = { command: string; check: string | null; /** Ends the session, also before each renewal. Boxes before it leave it out. */ signOut?: string | null; env: Record<string, string>; secrets: string[]; renew: boolean }

export type Program = {
  id: string; name: string; summary: string; trust: Trust
  /** Boxes before ADR 0031 leave it out. */
  source?: ProgramSource
  /** What Ace and the agents type. */
  command?: string | null
  version: string | null
  /** A newer one the box can install. */
  newVersion: string | null
  /** Null: it needs none. */
  signIn: {
    state: 'in' | 'out' | 'checking'; account: string | null
    /** A code or a question comes before the page. */
    startsHere: boolean
    canSignOut: boolean
    /** What the owner's own program is started with to sign in. */
    command: string | null
  } | null
  /** A sign in that is under way. */
  flow: LoginFlow | null
  /** The owner's own program: its setup. Null: Agentbox knows the program. Left out by boxes before ADR 0031. */
  setup?: ProgramSetup | null
}

/** A program before it is installed. Nothing of it ran; files and scripts were only fetched for their checksum. */
export type FoundProgram = {
  id: string; name: string; summary: string
  /** Boxes before ADR 0031 only know npm and leave it out. */
  source?: Exclude<ProgramSource, 'host'>
  /** Null: the file or the script tells none. */
  version: string | null
  /** The command it brings; for downloads and scripts a guess the owner can correct. */
  command: string; publisher: string | null; homepage: string | null
  /** What is fetched: `package@version`, `package==version`, or the address of the file or script. */
  runs?: string
  sha256?: string | null
  /** False for install scripts: only the script is pinned, not what it downloads. */
  pinned?: boolean
  warning?: string | null
  /** For `accept` of `toolkit/apply`: exactly this version, file or script. */
  accept: string
}

/** The terminal of a running sign in; what was typed as secret shows as •••. */
export type ProgramScreen = { flowId: string; state: LoginFlow['state']; lines: string[]; cursor: { row: number; col: number } }
export const PROGRAM_KEYS = ['enter', 'tab', 'escape', 'backspace', 'space', 'up', 'down', 'left', 'right', 'ctrl-c', 'ctrl-d'] as const
export type ProgramKey = (typeof PROGRAM_KEYS)[number]

/** Programs ask in English; yes and no are the box's words. */
export const optionLabel = (option: string) => (option === 'Yes' ? t('Ja') : option === 'No' ? t('Nein') : option)

export const sourceLabel = (source: FoundProgram['source'] | undefined) =>
  source === 'pypi' ? 'PyPI' : source === 'download' ? t('Datei zum Herunterladen') : source === 'script' ? t('Installationsskript') : 'npm'

/** Why a setup can not be saved, in the owner's words. */
export function setupProblemText(problem: SetupProblem): string {
  switch (problem.kind) {
    case 'command': return t('Gib den Befehl zum Anmelden oder Einrichten an.')
    case 'name': return t('„{name}“ geht nicht als Name: nur Großbuchstaben, Ziffern und _, zum Beispiel MEIN_NAME.', { name: problem.name })
    case 'reserved': return t('„{name}“ gilt für alle Programme und lässt sich hier nicht setzen.', { name: problem.name })
    case 'secret': return t('„{name}“ klingt nach einem Schlüssel. Trag ihn unten bei den Geheimnissen ein.', { name: problem.name })
    case 'value': return t('Der Wert von „{name}“ sieht aus wie ein Schlüssel. Trag ihn unten bei den Geheimnissen ein.', { name: problem.name })
    case 'twice': return t('„{name}“ steht zweimal da.', { name: problem.name })
  }
}
