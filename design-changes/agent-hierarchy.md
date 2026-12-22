# Design changes: agents as a tree under Hermes

Source: Doop canvas "Agentbox UI · Design System" (ALAjzhpB8M), page main, approved and merged on 2026-12-21.
- Phone: **Paseo-Agents** `ZGSMZmkpnD` (tree), **Agent-Detail mit Unteragents** `NeyXWuJfzO`, **Thread · Agent-Baum** `qTwQXD92h_`.
- Desktop: **Desktop · Thread · Paseo-Agents + Limit** `Mil1tFnG35` (pane), **Desktop · Agents · Übersicht** `IHZKV-2Z-r`
  (full overview), **Desktop · Thread · Agent-Baum im Chat** `SCVp9_dLAD`.
- Components **AgentNode**, **AgentBranch**, **AgentsButton**, **AgentCrumbs**, **AgentTreeCard**.

The agents button used to open a flat list. Now Hermes is the root: the chat's agents hang under it, a successor
under its predecessor, and an agent's background tasks (Claude Code subagents, shells, monitors) under the agent.

## Frames → code
| Frame / component | Code |
|---|---|
| Tree data: Hermes › agents › successors › background tasks; filters Alle / Aktiv / Wartet / Fertig; done branches start folded | `app/src/lib/agent-tree.ts` (pure, tested in `app/test/agent-tree.test.ts`) |
| AgentNode (tile 24 / compact 20, state dot, rails, elbows, count pill + chevron), AgentBranch rails | `AgentTreeRows` in `app/src/components/agents/AgentTree.tsx` (rows flattened with rail gutters) |
| AgentsButton (pill, count, dot: info pulsing while running, warning when waiting) | `AgentsButton`, used in the thread header (`ThreadPane.tsx`) |
| AgentCrumbs (Hermes › parent › agent) | `AgentCrumbs` in the agent header (phone, pane) and over the detail (overview) |
| Agent detail: status card with goal and facts, "Unteragents" list (compact), "Verlauf", read-only note | `DetailHead` + `ReadOnlyNote` in `AgentPane.tsx` |
| Pane header: Baum / Liste toggle, expand to the overview | `Segmented` + `agents-wide` button; Liste keeps the old flat list |
| Desktop overview: tree 460 px left, detail right, "Im Chat zeigen", "In Paseo öffnen" | `AgentPane wide`, `Pane { kind: 'agents', wide }` (`nav.ts`), full width in `DesktopHome.tsx` |
| AgentTreeCard in the chat (agent, its successors and background tasks, "Alle Agents ansehen") | the agent create card in `MessageView.tsx` |

## Not built
- Keyboard ↑ ↓ ← → in the overview tree.
- Background tasks have no state or transcript of their own in Paseo; they show as running in the background and
  their detail points to the parent's transcript.
