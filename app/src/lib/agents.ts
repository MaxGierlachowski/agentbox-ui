// Agents of a chat: the agents of plugin agent sources (ADR 0033) and the agents Hermes starts itself (delegate_task subagents,
// terminal `hermes chat` runs, background processes; provider 'hermes'). One list, one look; only the
// label and icon differ.
import { Bot, Cog, GitFork, SquareTerminal } from 'lucide-react-native'
import type { AgentMatch, AgentChip } from '@shared/types'
import { t } from '@/lib/i18n'

type AgentLike = Pick<AgentChip, 'provider' | 'providerLabel' | 'kind' | 'account'> & { match?: AgentMatch }

export const isHermesAgent = (a: { provider?: string } | { id: string }) => ('provider' in a && a.provider === 'hermes') || ('id' in a && a.id.startsWith('hermes:'))

/** The source's label (from the server) · "Subagent" · "Hintergrundprozess" · "Terminal · support" (the Hermes profile the run used). */
export function agentKindLabel(a: AgentLike) {
  if (a.provider !== 'hermes') return a.providerLabel || a.provider || t('Agent')
  const base = a.kind === 'terminal' ? t('Terminal') : a.kind === 'process' ? t('Hintergrundprozess') : t('Subagent')
  return a.account ? `${base} · ${a.account}` : base
}

export const agentIcon = (a: AgentLike) => (a.provider !== 'hermes' ? Bot : a.kind === 'terminal' ? SquareTerminal : a.kind === 'process' ? Cog : GitFork)

/** Terminal runs carry no parent id in Hermes; they are tied to the chat by prompt or start time. */
export const agentMatchNote = (m?: AgentMatch) => (m === 'time' ? t('zugeordnet über die Startzeit (Heuristik)') : m === 'prompt' ? t('zugeordnet über den Prompt (Heuristik)') : null)

/** Read-only transcript of an agent. */
export const agentTimelinePath = (id: string) => `/api/agents/${encodeURIComponent(id)}/timeline`
