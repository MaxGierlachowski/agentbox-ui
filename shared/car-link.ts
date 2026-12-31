// The QR code of a car that wants to be paired (ADR 0057), as the car app shows it:
//   https://<ui host>/agentbox-ui/car/#car=<iroh endpoint id>&relay=<its home relay>&name=<the car's name>&s=<one-time secret>
// The phone camera opens the small page site/car/, which opens the app with hermesui://car?… (the fragment as its query); the
// app's own scanner reads either. `car` is a throwaway endpoint that listens while the code is shown, `s` proves to
// the car that the phone saw the code. Both live a few minutes. The part behind # never reaches a web server.

export type CarLink = { endpointId: string; relayUrl?: string; name: string; secret: string }

/** Longest car name shown; the rest is cut. The name comes from the code, so it is only a hint. */
const NAME_MAX = 40

function paramsOf(text: string): URLSearchParams | null {
  const hash = text.indexOf('#')
  const query = text.indexOf('?')
  if (hash >= 0) return new URLSearchParams(text.slice(hash + 1))
  if (query >= 0) return new URLSearchParams(text.slice(query + 1))
  return null
}

/** The car's code, or null for anything else (a pairing link of a box among them). */
export function readCarLink(input: string): CarLink | null {
  const params = paramsOf(input.trim())
  if (!params) return null
  const endpointId = (params.get('car') || '').toLowerCase()
  const secret = (params.get('s') || '').toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(endpointId) || !/^[0-9a-f]{32,64}$/.test(secret)) return null
  const relay = params.get('relay') || ''
  const name = (params.get('name') || '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
  return { endpointId, ...(/^https:\/\/[^\s/]+/.test(relay) ? { relayUrl: relay } : {}), name, secret }
}

/** What the phone sends to the car: the secret from the code, a fresh pairing link of the chosen box and its name. */
export const carMessage = (car: CarLink, link: string, box: string) => JSON.stringify({ v: 1, secret: car.secret, link, box })

export type CarAnswer = { ok: true } | { ok: false; error: 'secret' | 'link' | 'pair' | 'busy' | 'unknown'; detail?: string }

/** The car's answer; anything unreadable counts as `unknown`. */
export function readCarAnswer(text: string): CarAnswer {
  try {
    const a = JSON.parse(text) as { ok?: unknown; error?: unknown; detail?: unknown }
    if (a.ok === true) return { ok: true }
    const error = ['secret', 'link', 'pair', 'busy'].includes(a.error as string) ? (a.error as 'secret') : 'unknown'
    return { ok: false, error, ...(typeof a.detail === 'string' && a.detail ? { detail: a.detail.slice(0, 200) } : {}) }
  } catch {
    return { ok: false, error: 'unknown' }
  }
}
