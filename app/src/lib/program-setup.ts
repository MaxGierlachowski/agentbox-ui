// The setup of the owner's own program (agentbox: programs/configure, ADR 0031) as the panel edits it, and who sees what.
// Only type imports: unit-tested with node --test (app/test/program-setup.test.ts).
import type { Me } from './me'
import type { FoundProgram, Program, ProgramSetup } from './programs'

/** Adding a program, setting one up and typing into it are the owner's alone (ADR 0031). Without a team everybody is. */
export const isOwner = (who: Pick<Me, 'role'> | null) => !who || who.role === 'owner'
/** The box knows setups, the terminal and other sources than npm: it sends `setup` with every program. */
export const knowsSetup = (programs: readonly Program[] | undefined) => !!programs?.some((p) => p.setup !== undefined)
/** Only downloads and scripts guess their command; npm and PyPI name it. */
export const guessesCommand = (found: FoundProgram) => found.source === 'download' || found.source === 'script'
/** The box's fixed warnings for scripts and downloads (agentbox `programs/sources.ts`); the app says them in its own words. */
export const SCRIPT_WARNING = "An install script is not pinned. Agentbox checks that the script is still exactly this one, but not what it downloads. It runs as the box's user, who is also Ace and the coding agents: it could read or change their files. It gets no root."
export const DOWNLOAD_WARNING = "Agentbox installs exactly the file with this checksum. The program runs as the box's user, who is also Ace and the coding agents."
/** What only the box's own text can say: null when it is missing or one of the known warnings the app already shows. */
export const otherWarning = (found: Pick<FoundProgram, 'warning'>) => {
  const text = found.warning?.trim()
  return !text || text === SCRIPT_WARNING || text === DOWNLOAD_WARNING ? null : text
}
/** The address of the page, unless it is the very address that is fetched. */
export const pageAddress = (found: Pick<FoundProgram, 'homepage' | 'runs'>) => (found.homepage && found.homepage !== found.runs ? found.homepage : null)
export const isCommandName =(name: string) => /^[a-z0-9][\w.-]*$/i.test(name) && name.length <= 64

/** A setting as the owner edits it, one row each. */
export type EnvRow = { name: string; value: string }
const envOf = (rows: EnvRow[]) => Object.fromEntries(rows.filter((r) => r.name.trim()).map((r) => [r.name.trim(), r.value]))

// The box's own rules (agentbox: programs/service.ts, checkEnv): checked here too, so the owner learns it before saving.
const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/
/** They change what every program does, or how a shell runs: not for one program. */
const NOT_ENV = /^(PATH|HOME|USER|LOGNAME|SHELL|PWD|IFS|ENV|BASH_ENV|PS4|TERM|TMPDIR|LD_\w*|DYLD_\w*|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PERL5OPT|PERL5LIB|RUBYOPT|RUBYLIB|GIT_\w*|SSH_\w*|XDG_\w*|BROWSER|EDITOR|VISUAL|PAGER)$/
/** A name that says it holds a key: it belongs to the secrets. */
export const soundsSecret = (name: string) => /TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|API_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH$/.test(name)
const looksLikeKey = (value: string) => /^[\w+/=-]{32,}$/.test(value) && /\d/.test(value) && /[a-z]/i.test(value)
/** A name a program's setting or secret can have. */
export const isEnvName = (name: string) => ENV_NAME.test(name) && !NOT_ENV.test(name)

/** What the owner changed. `secrets`: set (a value) or removed (null); the others stay as they are. */
export type SetupDraft = { command: string; check: string; signOut: string; env: EnvRow[]; secrets: Record<string, string | null>; renew: boolean }
export const draftOf = (setup: ProgramSetup): SetupDraft => ({
  command: setup.command, check: setup.check ?? '', signOut: setup.signOut ?? '', env: Object.entries(setup.env).map(([name, value]) => ({ name, value })), secrets: {}, renew: setup.renew,
})

/** The names of the secrets once the draft is saved. */
export const secretsAfter = (setup: ProgramSetup, secrets: SetupDraft['secrets']) =>
  [...new Set([...setup.secrets, ...Object.keys(secrets)])].filter((name) => secrets[name] !== null && (secrets[name] !== '' || setup.secrets.includes(name)))

/** The box renews only with a check and a secret. */
export const canRenew = (setup: ProgramSetup, draft: SetupDraft) => !!draft.check.trim() && secretsAfter(setup, draft.secrets).length > 0

export type SetupProblem = { kind: 'command' } | { kind: 'name' | 'reserved' | 'secret' | 'value' | 'twice'; name: string }
/** Why the box would refuse the draft; null: it can be saved. */
export function setupProblem(draft: SetupDraft): SetupProblem | null {
  if (!draft.command.trim()) return { kind: 'command' }
  const rows = draft.env.map((r) => ({ name: r.name.trim(), value: r.value })).filter((r) => r.name)
  const names = rows.map((r) => r.name)
  const wrong = names.find((n) => !ENV_NAME.test(n))
  if (wrong) return { kind: 'name', name: wrong }
  const reserved = names.find((n) => NOT_ENV.test(n))
  if (reserved) return { kind: 'reserved', name: reserved }
  const secret = names.find(soundsSecret)
  if (secret) return { kind: 'secret', name: secret }
  const key = rows.find((r) => looksLikeKey(r.value))
  if (key) return { kind: 'value', name: key.name }
  const twice = names.find((n, i) => names.indexOf(n) !== i)
  return twice ? { kind: 'twice', name: twice } : null
}

export type ConfigureInput = { id: string; command?: string; check?: string; signOut?: string; env?: Record<string, string>; secrets?: Record<string, string | null>; renew?: boolean }
/** `programs/configure` with only what changed; null: nothing did. */
export function configureInput(id: string, setup: ProgramSetup, draft: SetupDraft): ConfigureInput | null {
  const input: ConfigureInput = { id }
  if (draft.command.trim() !== setup.command) input.command = draft.command.trim()
  if (draft.check.trim() !== (setup.check ?? '')) input.check = draft.check.trim()
  if (draft.signOut.trim() !== (setup.signOut ?? '')) input.signOut = draft.signOut.trim()
  const env = envOf(draft.env)
  if (JSON.stringify(env) !== JSON.stringify(setup.env)) input.env = env
  // A field left empty and removing one that was never saved are nothing to send.
  const secrets = Object.fromEntries(Object.entries(draft.secrets).filter(([name, value]) => (value === null ? setup.secrets.includes(name) : value !== '')))
  if (Object.keys(secrets).length) input.secrets = secrets
  const renew = draft.renew && canRenew(setup, draft)
  if (renew !== setup.renew) input.renew = renew
  return Object.keys(input).length > 1 ? input : null
}
