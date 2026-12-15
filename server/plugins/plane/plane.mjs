// The Plane REST API (https://developers.plane.so/api-reference) through ctx.http.fetch: the instance's host is
// the plugin's URL setting (net:setting:instanceUrl, ADR 0029), the personal API token goes in X-API-Key. Cursor
// pagination, the rate limit (Plane Cloud: 60 requests a minute per key) with a budget of our own and backoff on 429,
// and errors with a kind the views turn into clear notices.

export class PlaneError extends Error {
  /** kind: setup (settings missing) | auth (token refused) | workspace (slug unknown) | forbidden | not_found | conflict | rate | network | http */
  constructor(kind, message, status = 0) {
    super(message);
    this.name = 'PlaneError';
    this.kind = kind;
    this.status = status;
  }
}

// Our own budget below Plane's limit (60/min): requests in the last minute, shared by sync and actions.
export const BUDGET_PER_MIN = 50;
const MAX_PAGES = 20;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const recent = [];

/** Waits until one more request fits into the budget (the oldest leaves the window). */
async function budget(now = () => Date.now()) {
  for (;;) {
    const t = now();
    while (recent.length && t - recent[0] > 60_000) recent.shift();
    if (recent.length < BUDGET_PER_MIN) { recent.push(t); return; }
    await sleep(Math.min(60_000 - (t - recent[0]) + 50, 15_000));
  }
}
/** For tests: forget the requests counted so far. */
export const resetBudget = () => { recent.length = 0; };

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
const message = (body, text) => String(body?.error || body?.detail || body?.message || (typeof body === 'object' && body ? Object.values(body).flat().find((x) => typeof x === 'string') : '') || text || '').slice(0, 300);

/**
 * @param {object} ctx  the plugin's ctx (http.fetch, secret)
 * @param {{ base: string, slug: string, token: string }} c  the API base (instance URL), the workspace slug, the API token
 */
export function planeClient(ctx, { base, slug, token }, { wait = sleep } = {}) {
  const api = `${base}/api/v1`;
  const ws = `${api}/workspaces/${encodeURIComponent(slug)}`;
  // Newer Plane calls work items `work-items`, older versions only `issues` (still answered by newer ones).
  let itemsPath = 'work-items';

  async function req(method, url, body, { retries = 2, okStatus = [] } = {}) {
    for (let attempt = 0; ; attempt++) {
      await budget();
      let r;
      try {
        r = await ctx.http.fetch(url, {
          method,
          headers: { 'x-api-key': token, accept: 'application/json', ...(body != null ? { 'content-type': 'application/json' } : {}) },
          ...(body != null ? { body: JSON.stringify(body) } : {}),
          timeoutMs: 30_000,
        });
      } catch (err) {
        if (attempt < retries) { await wait(1000 * 2 ** attempt); continue; }
        throw new PlaneError('network', `Plane is not reachable: ${err.message}`);
      }
      if (r.status === 429 || r.status >= 500) {
        if (attempt < retries) {
          const reset = Number(r.headers?.['x-ratelimit-reset']);
          const after = Number(r.headers?.['retry-after']);
          const ms = after > 0 ? after * 1000 : reset > 1e9 ? reset * 1000 - Date.now() : 2000 * 2 ** attempt;
          await wait(Math.max(500, Math.min(ms, 60_000)));
          continue;
        }
        throw new PlaneError(r.status === 429 ? 'rate' : 'http', r.status === 429 ? 'Plane rate limit reached; trying again with the next sync' : `Plane answered ${r.status}`, r.status);
      }
      const data = r.text ? json(r.text) : null;
      if (r.ok || okStatus.includes(r.status)) return { status: r.status, data };
      // Plane answers 401 without a token, 403 "Given API token is not valid" for a wrong one, and a plain 403
      // (no permission) for a workspace or project the token's user is not in (verified on CE 1.5.1).
      if (r.status === 401 || (r.status === 403 && /token/i.test(message(data, '')))) throw new PlaneError('auth', 'Plane refused the API token (invalid, expired or deleted)', r.status);
      if (r.status === 403) throw new PlaneError('forbidden', `Plane: no permission (${message(data, '403')})`, 403);
      if (r.status === 409) throw new PlaneError('conflict', `Plane: already exists (${message(data, '409')})`, 409);
      if (r.status === 404) throw new PlaneError('not_found', `Plane: not found (${message(data, '404')})`, 404);
      throw new PlaneError('http', `Plane answered ${r.status}: ${message(data, r.text)}`, r.status);
    }
  }

  /** Every page of a cursor-paginated list (results, next_cursor, next_page_results), or a plain array. `until(item)` stops early. */
  async function list(url, { query = {}, until } = {}) {
    const out = [];
    let cursor = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const u = new URL(url);
      for (const [k, v] of Object.entries(query)) if (v != null && v !== '') u.searchParams.set(k, String(v));
      if (cursor) u.searchParams.set('cursor', cursor);
      const { data } = await req('GET', u.toString());
      const rows = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
      for (const row of rows) {
        if (until && until(row)) return out;
        out.push(row);
      }
      if (Array.isArray(data) || !data?.next_page_results || !data?.next_cursor || !rows.length) return out;
      cursor = String(data.next_cursor);
    }
    return out;
  }

  /** The work-items path of this instance (falls back to `issues` once when `work-items` is unknown). */
  async function items(fn) {
    try { return await fn(itemsPath); } catch (err) {
      if (err.kind !== 'not_found' || itemsPath !== 'work-items') throw err;
      itemsPath = 'issues';
      return fn(itemsPath);
    }
  }
  const project = (pid) => `${ws}/projects/${encodeURIComponent(pid)}`;

  return {
    get itemsPath() { return itemsPath; },
    /** The token's account. 401 → auth. */
    me: async () => (await req('GET', `${api}/users/me/`)).data,
    /** Projects of the workspace the token may see. A 404 here means the workspace slug is wrong. */
    async projects() {
      try { return await list(`${ws}/projects/`, { query: { per_page: 100 } }); } catch (err) {
        // A wrong slug looks like a missing permission (403) or not found (404).
        if (err.kind === 'not_found' || err.kind === 'forbidden') throw new PlaneError('workspace', `Plane has no workspace "${slug}" for this token's account`, err.status);
        throw err;
      }
    },
    states: (pid) => list(`${project(pid)}/states/`, { query: { per_page: 100 } }),
    labels: (pid) => list(`${project(pid)}/labels/`, { query: { per_page: 100 } }),
    members: (pid) => list(`${project(pid)}/members/`, { query: { per_page: 100 } }),
    cycles: (pid) => list(`${project(pid)}/cycles/`, { query: { per_page: 100 } }),
    cycleItems: (pid, cid) => list(`${project(pid)}/cycles/${encodeURIComponent(cid)}/cycle-issues/`, { query: { per_page: 100 } }),
    /** Work items, newest change first; `until(item)` stops at the first item the last sync saw already. */
    workItems: (pid, { until, perPage = 100 } = {}) => items((p) => list(`${project(pid)}/${p}/`, { query: { per_page: perPage, order_by: '-updated_at' }, until })),
    workItem: (pid, id) => items(async (p) => (await req('GET', `${project(pid)}/${p}/${encodeURIComponent(id)}/`)).data),
    update: (pid, id, patch) => items(async (p) => (await req('PATCH', `${project(pid)}/${p}/${encodeURIComponent(id)}/`, patch)).data),
    remove: (pid, id) => items(async (p) => (await req('DELETE', `${project(pid)}/${p}/${encodeURIComponent(id)}/`, null, { okStatus: [204] })).data),
    comments: (pid, id) => items((p) => list(`${project(pid)}/${p}/${encodeURIComponent(id)}/comments/`, { query: { per_page: 100 } })),
    comment: (pid, id, body) => items(async (p) => (await req('POST', `${project(pid)}/${p}/${encodeURIComponent(id)}/comments/`, body)).data),
    activities: (pid, id) => items((p) => list(`${project(pid)}/${p}/${encodeURIComponent(id)}/activities/`, { query: { per_page: 50 } })),
  };
}
