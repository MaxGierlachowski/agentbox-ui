// Whether a tool call of a transcript failed, finished or still runs, for the chat's tool card (the
// collapsed card shows "1 Fehler" / "Läuft"). Hermes persists a turn's assistant row with its tool_calls
// before the tools run and each result right after it, so the transcript alone tells the state: a call with
// a result row finished (failed or not), a call without one runs while the turn runs.
//
// toolFailed() follows Hermes' own verdict (agent/display.py _detect_tool_failure, tools/results.py), the one
// its CLI and Slack show as "[exit 1]": read-only, we only judge the stored result text.

const FILE_MUTATING = new Set(['write_file', 'patch']);
// A quoted "error"/"failed" near the start marks a failure, unless its value is empty ("error": null).
const FAILURE_MARKER = /"(?:error|failed)"(?!\s*:\s*(?:null|false|0|""|\[\]|\{\})\s*(?:[,}\]]|$))/gi;
const FAILED_STATUSES = new Set(['failed', 'error']);

const parse = (text) => {
  try {
    const v = JSON.parse(text.trim());
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
};

function hasFailureMarker(text) {
  const head = text.slice(0, 600);
  for (const m of head.matchAll(FAILURE_MARKER)) if (m.index < 500) return true;
  return text.startsWith('Error');
}

/** A JSON result that failed by its shape: status failed/error, or a batch where every item has an error. */
function shapeFailed(data) {
  if (FAILED_STATUSES.has(String(data.status ?? '').toLowerCase())) return true;
  const items = data.results;
  return Array.isArray(items) && items.length > 0 && items.every((i) => i && typeof i === 'object' && !Array.isArray(i) && i.error);
}

/** Hermes' verdict on a stored tool result: true when the call failed. */
export function toolFailed(name, content) {
  if (content == null) return false;
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  const data = parse(text);
  // A write that landed is a success even if the payload mentions an error.
  if (data && FILE_MUTATING.has(name) && !data.error && (name === 'write_file' ? 'bytes_written' in data : data.success === true)) return false;
  // A refused redundant call or the user's Deny on an approval is an answer, not a failed call.
  if (data && (data.guardrail_refusal === true || data.declined === true)) return false;
  if (data?.user_summary) return true;
  if (name === 'terminal') {
    const code = data?.exit_code;
    return code != null && code !== 0;
  }
  if (data) {
    const err = data.error || data.message;
    if (err && (data.success === false || 'error' in data)) return true;
    return shapeFailed(data);
  }
  return hasFailureMarker(text);
}

/** 'error' or 'done' for a tool call with a result row. */
export const resultStatus = (name, content) => (toolFailed(name, content) ? 'error' : 'done');
