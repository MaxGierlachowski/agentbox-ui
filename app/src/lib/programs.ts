// The command line programs on the box and their sign in (agentbox: programs/*, ADR 0024). The box runs the sign in and
// tells what the program shows: a page, a code or a question.
import type { LoginFlow } from './box-api'
import type { Trust } from './finder'
import { t } from './i18n'

export type Program = {
  id: string; name: string; summary: string; trust: Trust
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
}
/** A program of npm, before it is installed. */
export type FoundProgram = { id: string; name: string; summary: string; version: string; command: string; publisher: string | null; homepage: string | null; accept: string }

/** Programs ask in English; yes and no are the box's words. */
export const optionLabel = (option: string) => (option === 'Yes' ? t('Ja') : option === 'No' ? t('Nein') : option)
