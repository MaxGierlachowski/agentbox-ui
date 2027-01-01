// Which pages may get a login (ADR 0058). Pure functions, no Node imports: the backend, the tests and the demo use
// them alike.
//
//   - Only https pages; plain http only on this machine (127.0.0.1, localhost, [::1]).
//   - The tab's origin must be EXACTLY one of the item's URL origins (scheme, host and port). No subdomains, no
//     "same site", no public-suffix guessing: login.example.com does not get example.com's login, example.com.evil.net
//     and examp1e.com get nothing. An item without URLs is filled nowhere.

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

export const isLoopbackHost = (host) => LOOPBACK.has(String(host || '').toLowerCase());

/** The origin of a URL a login may be filled into, or null (not http(s), http off this machine, credentials in it). */
export function fillableOrigin(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (u.username || u.password) return null;
  if (u.protocol === 'https:') return u.origin;
  if (u.protocol === 'http:' && isLoopbackHost(u.hostname)) return u.origin;
  return null;
}

/**
 * The origins an item's URLs stand for. Proton stores what the user typed, often without a scheme ("example.com"):
 * such an entry means https://example.com. Entries that are not a URL are dropped.
 */
export function itemOrigins(urls) {
  const out = new Set();
  for (const raw of Array.isArray(urls) ? urls : []) {
    const s = String(raw || '').trim();
    if (!s) continue;
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
    const o = fillableOrigin(withScheme);
    if (o) out.add(o);
  }
  return [...out];
}

/** Why `pageUrl` may not get this item's login, or null when it may. */
export function originRefusal(pageUrl, urls) {
  const origin = fillableOrigin(pageUrl);
  if (!origin) {
    let u = null;
    try { u = new URL(String(pageUrl)); } catch { /* not a URL */ }
    if (u?.protocol === 'http:') return `the page is not https (${u.origin}): logins are filled only into https pages (plain http only on this machine)`;
    return 'the tab does not show a web page a login can be filled into';
  }
  const allowed = itemOrigins(urls);
  if (!allowed.length) return 'the item has no website (URL), so it is filled nowhere: add the site\'s address to the item first';
  if (!allowed.includes(origin)) return `the tab shows ${origin}, which is not one of the item's websites (${allowed.join(', ')}); logins are filled only into exactly these origins`;
  return null;
}
