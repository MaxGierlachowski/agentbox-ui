// Pairing a car by its QR code (ADR 0057). The car shows a code with a throwaway iroh endpoint and a one-time secret;
// this phone, after the explicit tap on "Koppeln", has the chosen box mint a pairing link and hands it to the car
// over iroh. The car redeems it like a typed link. The code holds a secret, so it stays in memory, never in an address.
import { carMessage, readCarAnswer } from '@shared/car-link'
import type { PairingCode, RemoteInfo } from '@shared/types'
import { boxPost, type Pairing } from './box-api'
import { api, ApiError, isNetworkError, Unauthorized } from './connection'
import { getState, switchAccount } from './store'
import { canReachCar, handOverToCar } from './transport'
import { demoCar, dropCar, heldCar } from './car-hold'

export { canReachCar }

/** Why the car could not be paired: each has its own words and way out (app/car.tsx). */
export type CarProblem = 'phone-offline' | 'box-old' | 'not-allowed' | 'too-many' | 'car-unreachable' | 'car-secret' | 'car-busy' | 'car-pair' | 'failed'
export class CarPairingError extends Error {
  constructor(readonly problem: CarProblem, readonly detail = '') { super(problem) }
}

function problemOf(e: unknown): CarPairingError {
  if (e instanceof CarPairingError) return e
  if (e instanceof Unauthorized) return new CarPairingError('not-allowed')
  if (e instanceof ApiError && e.status === 429) return new CarPairingError('too-many')
  if (e instanceof ApiError && e.status === 404) return new CarPairingError('box-old')
  if (isNetworkError(e)) return new CarPairingError('phone-offline')
  return new CarPairingError('failed', e instanceof Error ? e.message : String(e))
}

/**
 * A fresh pairing link of the open box. On an agentbox (proxy mode) the box itself mints it (`devices/pairStart`, the
 * car belongs to whoever is signed in on this phone); else agentbox-ui does (`POST /api/pair`, ADR 0048).
 * `cancel` takes back a code the car never used; agentbox's window ends by itself.
 */
async function mintLink(): Promise<{ link: string; cancel: () => Promise<unknown> }> {
  const info = await api<RemoteInfo>('/api/remote')
  if (info.remote?.auth === 'proxy') {
    const p = await boxPost<Pairing>('devices/pairStart', { kind: 'other' }, 20_000)
    return { link: p.pwaLink, cancel: async () => {} }
  }
  // An agentbox-ui from before ADR 0048 lets only its own machine mint codes.
  if (!info.pairing) throw new CarPairingError('box-old')
  if (!info.pairing.allowed) throw new CarPairingError('not-allowed')
  const code = await api<PairingCode>('/api/pair', { method: 'POST' })
  return { link: code.link, cancel: () => api(`/api/pair/${code.id}`, { method: 'DELETE' }).catch(() => {}) }
}

/** The car takes the link, redeems it and answers; the box's own wait for that is up to 30 s. */
const CAR_TIMEOUT_MS = 60_000

/** Pairs the held car with the account `accountId` (opened first when another one is open), named `box` in the car. */
export async function pairCar(accountId: string, box: string): Promise<void> {
  const car = heldCar()
  if (!car) throw new CarPairingError('failed')
  const { demo, account } = getState()
  if (!demo && account !== accountId) await switchAccount(accountId)
  if (getState().auth !== 'ok') throw new CarPairingError('phone-offline')
  let minted: Awaited<ReturnType<typeof mintLink>>
  try { minted = await mintLink() } catch (e) { throw problemOf(e) }
  let text: string | null
  try {
    text = demo ? await demoAnswer() : await handOverToCar(car, carMessage(car, minted.link, box), CAR_TIMEOUT_MS)
  } catch {
    text = null
  }
  const answer = text === null ? null : readCarAnswer(text)
  if (!answer?.ok) {
    await minted.cancel()
    if (!answer) throw new CarPairingError('car-unreachable')
    throw new CarPairingError(answer.error === 'secret' ? 'car-secret' : answer.error === 'busy' ? 'car-busy' : 'car-pair', answer.detail)
  }
  dropCar()
}

/** The demo's car (car-hold.ts): answers after a moment, unless it is the one that never does or was not let in. */
async function demoAnswer(): Promise<string | null> {
  await new Promise((r) => setTimeout(r, 1200))
  if (demoCar() === 'unreachable') return null
  return JSON.stringify(demoCar() === 'refused' ? { ok: false, error: 'pair', detail: 'HTTP 401' } : { ok: true })
}
