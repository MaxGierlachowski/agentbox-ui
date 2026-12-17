// Tool calls inside a Hermes transcript row: Hermes calls a tool directly or through its deferred-tool wrapper
// `tool_call` ({ calls: [{ name, arguments }] }, `calls` sometimes stored as a JSON string). callsOf() flattens
// both into tool_call_id -> [{ name, args }]. Used by Hermes' own child agents (src/hermes-children.mjs) and by
// agent sources of plugins that tie a chat to their agents (ADR 0033).

export const parseArgs = (raw) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || '{}') || {}; } catch { return {}; }
};

/** tool_call_id -> [{ name, args }] from one assistant row's tool_calls (wrapper calls flattened). */
export function callsOf(toolCallsJson) {
  const out = new Map();
  let calls = [];
  try { calls = JSON.parse(toolCallsJson || '[]'); } catch { return out; }
  for (const c of Array.isArray(calls) ? calls : []) {
    const name = c?.function?.name || c?.name || '';
    const args = parseArgs(c?.function?.arguments ?? c?.arguments);
    let list = [{ name, args }];
    if (name === 'tool_call') {
      let inner = args.calls;
      if (typeof inner === 'string') { try { inner = JSON.parse(inner); } catch { inner = []; } }
      if (!Array.isArray(inner) && args.name) inner = [{ name: args.name, arguments: args.arguments }];
      list = (Array.isArray(inner) ? inner : []).map((x) => ({ name: x?.name || '', args: parseArgs(x?.arguments) }));
    }
    if (c?.id) out.set(c.id, list);
  }
  return out;
}

