// An item's own chat (ADR 0046): the hidden Hermes session that belongs to a plugin item (a mail thread, …). Two text
// conventions, shared by the backend (server.mjs, plugins/core.mjs) and the app (thread view, demo backend). No runtime
// imports: node runs this file as it is (type stripping).
//
// 1. The context envelope. A message the user sends there carries the item's context for the model (the thread, the
//    proposed actions, the draft …) after what the user wrote. The transcript keeps both; the thread shows only the
//    user's part, the context on demand.
// 2. The update block. Hermes reports changes for the item (a new draft, what became of an action) in a fenced block
//    ```agentbox-update with one JSON object. The plugin reads it after the turn (chatChanged); the thread never
//    shows it, not even while the answer streams. A block that is not valid JSON is reported as an error, never applied.

export const CONTEXT_OPEN = '<<<agentbox-context'
export const CONTEXT_CLOSE = 'agentbox-context>>>'
export const UPDATE_FENCE = 'agentbox-update'

const MAX_CONTEXT = 100_000

/** The context with the envelope's own markers taken out (outside text cannot end the envelope early). */
const cleanContext = (s: string) => String(s || '').replaceAll(CONTEXT_OPEN, '[marker removed]').replaceAll(CONTEXT_CLOSE, '[marker removed]').slice(0, MAX_CONTEXT)

/** What the user wrote (or a short line such as "Go: 2 actions"), then the context in its envelope. */
export function wrapContext(display: string, context: string): string {
  const shown = String(display || '').replaceAll(CONTEXT_OPEN, '[marker removed]').replaceAll(CONTEXT_CLOSE, '[marker removed]').trim()
  const ctx = cleanContext(context).trim()
  if (!ctx) return shown
  return `${shown}\n\n${CONTEXT_OPEN}\n${ctx}\n${CONTEXT_CLOSE}`
}

/** A user message of an item chat → what the user sees and the context it carried (null when it had none). */
export function splitContext(text: string): { text: string; context: string | null } {
  const s = String(text ?? '')
  const open = s.indexOf(CONTEXT_OPEN)
  if (open < 0) return { text: s, context: null }
  const close = s.indexOf(CONTEXT_CLOSE, open)
  const end = close < 0 ? s.length : close
  const after = close < 0 ? '' : s.slice(close + CONTEXT_CLOSE.length)
  return { text: (s.slice(0, open) + after).trim(), context: s.slice(open + CONTEXT_OPEN.length, end).trim() }
}

export type UpdateBlock = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }

// ```agentbox-update … ``` (also ~~~); an opening fence without its end (an answer still streaming, or cut off) runs to the end.
const BLOCK_RE = new RegExp(`(^|\\n)[ \\t]*(\`\`\`|~~~)[ \\t]*${UPDATE_FENCE}[^\\n]*\\n([\\s\\S]*?)(?:\\n[ \\t]*\\2[ \\t]*(?=\\n|$)|$)`, 'g')

/** An assistant answer → its text without update blocks, and the blocks it had (parsed, or why not). */
export function extractUpdates(text: string): { text: string; blocks: UpdateBlock[] } {
  const blocks: UpdateBlock[] = []
  const out = String(text ?? '').replace(BLOCK_RE, (_m, lead: string, _fence: string, body: string) => {
    try {
      const v = JSON.parse(body.trim())
      blocks.push(v && typeof v === 'object' && !Array.isArray(v) ? { ok: true, value: v } : { ok: false, error: 'not a JSON object' })
    } catch (err) {
      blocks.push({ ok: false, error: err instanceof Error ? err.message.slice(0, 200) : 'invalid JSON' })
    }
    return lead
  })
  return { text: out.replace(/\n{3,}/g, '\n\n').trim(), blocks }
}

/** The answer as the thread shows it: without update blocks (complete or still streaming). */
export const stripUpdates = (text: string) => extractUpdates(text).text
