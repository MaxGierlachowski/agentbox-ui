// Settings → Usage, "Abo-Limits": how much of each cloud subscription the box uses is spent, per usage window
// (the 5-hour session, the week, a model's week) with the time it resets. Two kinds of source:
//   hermes   the subscriptions Hermes itself is signed in to (Claude OAuth, ChatGPT/Codex, …): the `usage` that
//            Hermes' own `model.options` attaches to each signed-in provider row. That is Hermes' cache of its
//            usage endpoints (agent/account_usage_cache.py), the same read its model picker does; Hermes
//            refreshes it itself in the background, with its own throttle and its read-only picker paths. No
//            `refresh` is asked for, nothing of Hermes' credentials is read here.
//   agents   an agent source of a plugin with `subscriptions()` (src/agent-sources.mjs): today Paseo's Claude
//            account pool (`paseo-claude-accounts list --usage`, plugins/paseo/host/accounts.mjs).
// A subscription that both use (the same Claude login: Hermes' claude_owner_fp equals the fingerprint of the
// Paseo account's login) is shown once, with both users. Without that proof both stay, each saying who uses it.
// Pay-per-use logins (API keys) have no windows and are left out. Each source is read at most every `ttlMs`
// (the usage endpoints rate-limit) and only while someone looks; a failed read keeps the last one with its age.

const ORDER = { session: 0, weekly: 1, model: 2, other: 3 };
const NAMES = { anthropic: 'Claude', 'openai-codex': 'ChatGPT', nous: 'Nous Portal' };
/** Providers whose windows are a pay-per-use key's quota, not a subscription. */
const KEY_QUOTA = new Set(['openrouter']);

export const SUBSCRIPTIONS_TTL_MS = 120_000;
/** A source that answered "still reading" is asked again this soon (once Hermes' background read landed). */
export const PENDING_RETRY_MS = 5_000;

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const time = (v) => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(String(v));
  return Number.isFinite(n) ? Math.round(n) : null;
};

/** A reason as the app may show it: short, one line, nothing that looks like a key or token. */
export function cleanReason(v) {
  const s = text(String(v ?? '')).replace(/\s+/g, ' ').replace(/[A-Za-z0-9_\-+/=.]{32,}/g, '…');
  return s ? s.slice(0, 160) : null;
}

/** What a reason means for a person; the app has the words (shared/types.ts SubscriptionReason). The raw text stays here. */
export function reasonCode(reason) {
  if (!reason) return null;
  if (/rate.?limit|\b429\b/i.test(reason)) return 'busy';
  if (/expired|rejected|log(ged)? ?in|oauth|unauthori[sz]ed|\b40[13]\b/i.test(reason)) return 'login';
  if (/time(d)? ?out/i.test(reason)) return 'timeout';
  return 'unknown';
}

/**
 * One usage window in the app's terms: `kind` session (5 hours), weekly, model (a model family's week, `model`
 * its name) or other (`label` as the provider names it). Paseo's ids (five_hour, weekly, weekly_model_fable,
 * label "Weekly · Fable") and Hermes' labels ("Current session", "Current week", "Opus week"; Codex "Session",
 * "Weekly") both map onto it.
 */
export function windowOf({ id, label, usedPct, resetsAt, scope }) {
  const key = text(id).toLowerCase();
  const name = text(label) || text(id);
  const out = { kind: 'other', label: name, usedPct: Math.max(0, Math.min(100, Number(usedPct))), resetsAt: time(resetsAt) };
  const modelId = /^(?:weekly_model|seven_day)_(.+)$/.exec(key)?.[1];
  if (modelId || scope === 'model') {
    const own = text(label);
    const fromLabel = own.includes('·') ? own.split('·').pop().trim() : own.replace(/\b(weekly|week|limit)\b/gi, '').trim();
    return { ...out, kind: 'model', model: fromLabel || capital((modelId || '').replace(/_/g, ' ')) };
  }
  if (key === 'five_hour' || /\b(session|5[ -]?h(our)?s?|five[ -]?hours?)\b/i.test(name)) return { ...out, kind: 'session' };
  if (key === 'weekly' || key === 'seven_day' || /\bweek(ly)?\b/i.test(name)) return { ...out, kind: 'weekly' };
  return out;
}

const sortWindows = (ws) => [...ws].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || String(a.model || '').localeCompare(String(b.model || '')));
const validWindows = (ws) => (Array.isArray(ws) ? ws : []).filter((w) => w && Number.isFinite(Number(w.used_percent ?? w.usedPct)));

/**
 * `model.options` results of Hermes' profiles -> subscriptions. A row counts when it is signed in and its
 * `usage` has windows: live ones, the last good reading after a failed refresh (`last_known`, stale with its
 * time and reason), or one row per account of a credential pool. `usage_pending` (Hermes is still reading, or a
 * key that has nothing to read) is left out; `pending` says whether any row was. `owners(slug)`: the login
 * fingerprints of the served profile's pool, used only when exactly one is known.
 */
export function hermesSubscriptions(results, { owners = () => [], now = Date.now() } = {}) {
  const items = [];
  let pending = false;
  for (const { profile, result } of results) {
    for (const row of Array.isArray(result?.providers) ? result.providers : []) {
      const slug = text(row?.slug).toLowerCase();
      if (!slug || row.authenticated === false || KEY_QUOTA.has(slug)) continue;
      if (row.usage_pending) pending = true;
      const usage = row.usage && typeof row.usage === 'object' ? row.usage : null;
      if (!usage) continue;
      const name = NAMES[slug] || text(row.name) || slug;
      const fps = owners(slug) || [];
      const base = { provider: slug, name, plan: null, account: null, owner: fps.length === 1 ? fps[0] : null, usedBy: [{ id: 'hermes', label: null }], profiles: [profile] };
      const map = (ws) => sortWindows(validWindows(ws).map((w) => windowOf({ label: w.label, usedPct: w.used_percent, resetsAt: w.resets_at, scope: w.scope })));
      if (validWindows(usage.windows).length) {
        items.push({ ...base, windows: map(usage.windows), at: now, stale: false, reason: null });
      } else if (usage.last_known && validWindows(usage.last_known.windows).length) {
        const lk = usage.last_known;
        items.push({ ...base, windows: map(lk.windows), at: time(lk.as_of), stale: true, reason: cleanReason(lk.reason) });
      } else if (Array.isArray(usage.accounts)) {
        const accounts = usage.accounts.filter((a) => validWindows(a?.windows).length);
        accounts.forEach((a, i) => items.push({
          ...base, owner: null, account: accounts.length > 1 ? `${i + 1}` : null, windows: map(a.windows), at: now, stale: false, reason: null,
        }));
      }
    }
  }
  // The same login seen through two profiles: once.
  const seen = new Map();
  const out = [];
  for (const it of items) {
    const key = `${it.provider}|${it.account || ''}|${JSON.stringify(it.windows)}`;
    const hit = seen.get(key);
    if (hit) { hit.profiles.push(...it.profiles); continue; }
    seen.set(key, it);
    out.push(it);
  }
  return { items: out, pending };
}

/** An agent source's subscriptions() answer -> subscriptions; its accounts are Claude logins today. */
export function sourceSubscriptions(src, answer) {
  const stale = !!answer?.error && answer.at != null;
  return (answer?.accounts || []).map((a) => ({
    provider: text(a.provider) || 'anthropic', name: NAMES[text(a.provider) || 'anthropic'] || text(a.provider), plan: text(a.plan) || null,
    account: text(a.label) || text(a.id) || null, owner: text(a.owner) || null, usedBy: [{ id: src.id, label: src.label }], profiles: [],
    windows: sortWindows(validWindows(a.windows).map((w) => windowOf(w))), at: answer.at ?? null, stale, reason: cleanReason(a.reason) || (stale ? cleanReason(answer.error) : null),
  }));
}

/**
 * Joins Hermes' and the agent sources' subscriptions: an agent account whose login fingerprint equals the one
 * of Hermes' only login of that provider is one subscription used by both. Its windows are the fresher reading
 * (the agent source's on a tie: it names the plan and the model windows).
 */
export function mergeSubscriptions(hermes, agents) {
  const out = hermes.map((it) => ({ ...it, usedBy: [...it.usedBy] }));
  for (const a of agents) {
    const same = a.owner && out.find((h) => h.usedBy.some((u) => u.id === 'hermes') && h.provider === a.provider && h.owner === a.owner);
    if (!same) { out.push(a); continue; }
    same.usedBy.push(...a.usedBy);
    same.plan = same.plan || a.plan;
    same.account = a.account;
    const useAgent = (!a.stale && a.windows.length) || same.stale || !same.windows.length;
    if (useAgent && a.windows.length) Object.assign(same, { windows: a.windows, at: a.at, stale: a.stale, reason: a.reason });
  }
  return out;
}

/** The view for the app: no owners, no profile names, reasons as codes; account names only with `names`. */
export function publicView(items, problems, { pending = false, names = false } = {}) {
  return {
    items: items.map((it, i) => ({
      key: `${it.provider}:${i}`, provider: it.provider, name: it.name, plan: it.plan, account: names ? it.account : null,
      usedBy: it.usedBy, windows: it.windows, at: it.at, stale: !!it.stale, reason: reasonCode(it.reason),
    })),
    problems: problems.map((p) => ({ ...p, reason: reasonCode(p.reason) })),
    ...(pending ? { pending: true } : {}),
  };
}

/**
 * The cache behind GET /api/usage/limits. `hermes()`: async, the `model.options` results of the profiles to
 * look at ([{ profile, result }]); `sources()`: the agent sources now registered; `owners(slug)`: Hermes' login
 * fingerprints. Each source is read at most every `ttlMs`, reads on their way are shared, a failed read keeps
 * the last good one (marked stale with its time) and says why.
 */
export class SubscriptionLimits {
  constructor({ hermes, sources = () => [], owners = () => [], ttlMs = SUBSCRIPTIONS_TTL_MS, timeoutMs = 30_000, now = Date.now, log = () => {} } = {}) {
    Object.assign(this, { hermes, sources, owners, ttlMs, timeoutMs, now, log });
    this.cache = new Map(); // source id -> { at, value, error, pending: Promise|null, retryAt }
  }

  async read(id, load) {
    const c = this.cache.get(id) || { at: -Infinity, value: null, error: null, pending: null, retryAt: 0 };
    this.cache.set(id, c);
    const due = this.now() - c.at >= this.ttlMs || (c.retryAt && this.now() >= c.retryAt);
    if (!c.pending && due) {
      c.pending = (async () => {
        let timer;
        try {
          const value = await Promise.race([load(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), this.timeoutMs); timer.unref?.(); })]);
          Object.assign(c, { value, error: null, at: this.now(), retryAt: value?.pending ? this.now() + PENDING_RETRY_MS : 0 });
        } catch (err) {
          Object.assign(c, { error: cleanReason(err?.message) || 'failed', at: this.now(), retryAt: 0 });
          this.log(`usage limits: ${id}: ${c.error}`);
        } finally { clearTimeout(timer); c.pending = null; }
      })();
    }
    if (c.pending && (!c.value || due)) await c.pending;
    return c;
  }

  /** `names`: whoever asks may see what the accounts are called. */
  async view({ names = false } = {}) {
    const problems = [];
    const hermes = await this.read('hermes', async () => hermesSubscriptions(await this.hermes(), { owners: this.owners, now: this.now() }));
    let hermesItems = hermes.value?.items || [];
    if (hermes.error) {
      hermesItems = hermesItems.map((it) => ({ ...it, stale: true, reason: it.reason || hermes.error }));
      if (!hermesItems.length) problems.push({ source: 'hermes', label: null, reason: hermes.error });
    }
    const agentItems = [];
    for (const src of this.sources()) {
      if (typeof src?.subscriptions !== 'function') continue;
      const c = await this.read(`source:${src.id}`, () => src.subscriptions());
      const answer = c.value;
      if (c.error && !answer) { problems.push({ source: src.id, label: src.label, reason: c.error }); continue; }
      if (!answer) continue; // the source has nothing to say (not configured)
      const items = sourceSubscriptions(src, answer);
      if (answer.error && !items.length) problems.push({ source: src.id, label: src.label, reason: cleanReason(answer.error) });
      agentItems.push(...items);
    }
    return publicView(mergeSubscriptions(hermesItems, agentItems), problems, { names, pending: !!hermes.value?.pending && !hermes.error });
  }
}
