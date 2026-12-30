// Pairing links: <ui-url>/#iroh=<gateway endpoint id>&relay=<relay url>[&rt=<its access key>]&pair=<one-time code>[&base=<path>]
// (from `agentbox-ui pair`, the remote dialog, or an agentbox's "Devices → Pair a device"). The native app
// also accepts hermesui://pair?iroh=…&relay=…&pair=…[&base=…] and the bare fragment.
//
// `base` is the path prefix the backend lives under behind a reverse proxy, e.g. /hermes on an agentbox:
// the pairing call and every later API call then go to {base}/api/…. Without it nothing changes.
//
// An invitation to an agentbox is the same link with &invite=<code>&key=<one-time iroh secret key> instead of
// `pair`: the key reaches nothing but joining, so the box stays closed for everybody else (agentbox ADR 0025).
//
// `unknown`: it asks for something this version does not know, or a part of it is missing. Never connect with it.

export type PairingLink = { endpointId: string; relayUrl?: string; relayToken?: string; code?: string; base?: string; invite?: { code: string; key: string }; unknown?: true }

const PLAIN = ['iroh', 'relay', 'rt', 'base']

/** '/hermes/' → '/hermes'; anything that is not a plain absolute path → ''. */
export function cleanBasePath(raw: unknown): string {
  const p = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : ''
  if (!p || !/^(\/[A-Za-z0-9._~-]+)+$/.test(p) || p.split('/').some((s) => s === '.' || s === '..')) return ''
  return p
}

export function parsePairingLink(input: string): PairingLink | null {
  const text = input.trim()
  if (!text) return null
  let params: URLSearchParams
  const hash = text.indexOf('#')
  const query = text.indexOf('?')
  if (hash >= 0) params = new URLSearchParams(text.slice(hash + 1))
  else if (query >= 0) params = new URLSearchParams(text.slice(query + 1))
  else params = new URLSearchParams(text)
  const endpointId = (params.get('iroh') || '').toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(endpointId)) return null
  const base = cleanBasePath(params.get('base'))
  const [invite, key] = [params.get('invite'), params.get('key')?.toLowerCase()]
  const invited = invite && key && /^[0-9a-f]{64}$/.test(key) ? { invite: { code: invite, key } } : {}
  const unknown = !params.get('pair') && !invited.invite && [...params.keys()].some((k) => !PLAIN.includes(k))
  return { endpointId, relayUrl: params.get('relay') || undefined, ...(params.get('rt') ? { relayToken: params.get('rt')! } : {}), code: params.get('pair') || undefined, ...(base ? { base } : {}), ...invited, ...(unknown ? { unknown } : {}) }
}
