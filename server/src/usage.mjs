// Settings → Usage: what the assistant used, from the figures Hermes keeps per session (sessions.*_tokens,
// estimated_cost_usd, actual_cost_usd, cost_status) in the state.db of every profile. Read-only, nothing stored.
// Coding agents of Paseo run on their own accounts and are not in there.
// Dollars: what a provider billed, else the list price of today (prices.mjs), else Hermes' own estimate.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const TOKENS = ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens'];
const ACTIVE_AT = 'COALESCE(last_activity_at, started_at)';
const TOP = 8;
/** The box's own runs (connection test, drafts of assistants); nobody asked for them. */
const OWN_SOURCE = 'tool';

/** A subscription costs nothing per token: `worthUsd` is what the same would cost at list price. */
function costs(row, listPrice) {
  if (row.cost_status === 'included') return { costUsd: 0, worthUsd: listPrice ?? 0, covered: true };
  return { costUsd: Number(row.actual_cost_usd) || (listPrice ?? (Number(row.estimated_cost_usd) || 0)), worthUsd: 0, covered: false };
}

/** The sessions of one profile that were active since `since`, sub-sessions counted to the chat they belong to. */
function readProfile(home, since, prices) {
  let db;
  try {
    db = new DatabaseSync(path.join(home, 'state.db'), { readOnly: true, timeout: 3000 });
    const has = new Set(db.prepare("SELECT name FROM pragma_table_info('sessions')").all().map((c) => c.name));
    if (!has.has('estimated_cost_usd')) return [];
    const col = (name) => (has.has(name) ? name : `NULL AS ${name}`);
    const cols = ['id', 'title', 'source', 'parent_session_id', 'estimated_cost_usd', ...['actual_cost_usd', 'cost_status', 'model', ...TOKENS].map(col)].join(', ');
    const parent = db.prepare(`SELECT ${cols} FROM sessions WHERE id = ?`);
    const known = new Map();
    const get = (id) => { if (!known.has(id)) known.set(id, parent.get(id)); return known.get(id); };
    const rootOf = (row) => {
      const seen = new Set([row.id]);
      for (let up; row.parent_session_id && !seen.has(row.parent_session_id) && (up = get(row.parent_session_id)); row = up) seen.add(up.id);
      return row;
    };
    return db.prepare(`SELECT ${cols} FROM sessions WHERE ${ACTIVE_AT} >= ?`).all(since).map((row) => ({
      root: rootOf(row),
      tokens: TOKENS.reduce((n, k) => n + (Number(row[k]) || 0), 0),
      ...costs(row, prices?.costOf(row) ?? null),
    })).filter((s) => s.root.source !== OWN_SOURCE && (s.tokens > 0 || s.costUsd > 0));
  } catch { return []; } finally { try { db?.close(); } catch { /* closed */ } }
}

/** What all sessions of a profile cost so far, or null when its store cannot be read. */
export function readCost(home) {
  let db;
  try {
    db = new DatabaseSync(path.join(home, 'state.db'), { readOnly: true, timeout: 3000 });
    const actual = db.prepare("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'actual_cost_usd'").get() ? 'NULLIF(actual_cost_usd, 0), ' : '';
    return db.prepare(`SELECT COALESCE(SUM(COALESCE(${actual}estimated_cost_usd, 0)), 0) AS usd FROM sessions`).get().usd;
  } catch { return null; } finally { try { db?.close(); } catch { /* closed */ } }
}

const add = (sum, s) => {
  sum.costUsd += s.costUsd;
  sum.tokens += s.tokens;
  sum.worthUsd += s.worthUsd;
  if (s.covered) sum.included += s.tokens;
  else if (!s.costUsd) sum.unpriced += s.tokens;
  return sum;
};
const empty = () => ({ costUsd: 0, worthUsd: 0, tokens: 0, included: 0, unpriced: 0 });
const byCost = (a, b) => (b.costUsd + b.worthUsd) - (a.costUsd + a.worthUsd) || b.tokens - a.tokens;

/**
 * What was used in the last `days` days: in total, per group (chats, routines, each other assistant) and the
 * chats and routines that used the most. `profiles`: `{ name, home }`; `main`: the served profile's name.
 * `prices`: a Prices (prices.mjs), or null to take Hermes' figures.
 */
export function readUsage(profiles, { main, days = 30, now = Date.now() / 1000, prices = null }) {
  const total = empty();
  const groups = new Map();
  const items = new Map();
  for (const { name, home } of profiles) {
    for (const s of readProfile(home, now - days * 86400, prices)) {
      const kind = name !== main ? 'agent' : s.root.source === 'cron' ? 'routine' : 'chat';
      const group = `${kind}:${kind === 'agent' ? name : ''}`;
      if (!groups.has(group)) groups.set(group, { kind, ...(kind === 'agent' ? { name } : {}), ...empty() });
      const item = `${name}:${s.root.id}`;
      if (!items.has(item)) items.set(item, { id: s.root.id, title: s.root.title || null, kind, ...(kind === 'agent' ? { name } : {}), ...empty() });
      for (const sum of [total, groups.get(group), items.get(item)]) add(sum, s);
    }
  }
  return { days, prices: prices?.view() ?? null, total, groups: [...groups.values()].sort(byCost), top: [...items.values()].sort(byCost).slice(0, TOP) };
}
