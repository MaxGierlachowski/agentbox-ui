// Cuts a dictation into parts that a speech to text without streaming can keep up with. Whisper always works on a
// window of 30 seconds: a part stays below it, so transcribing the open part again costs the same however long the
// whole dictation gets. Parts end at a pause where possible. No platform imports: unit-tested (test/phrases.test.ts).

export const RATE = 16000
const MIN_S = 12
const MAX_S = 28
const PAUSE_S = 0.5
/** Louder than the quietest moment so far by this factor, and than a hiss: speech. */
const OVER_NOISE = 3
const HISS = 0.004

const loudness = (piece: Float32Array) => Math.sqrt(piece.reduce((sum, x) => sum + x * x, 0) / piece.length)

export class Phrases {
  private open: Float32Array[] = []
  private samples = 0
  private silent = 0
  private voiced = false
  private noise = Infinity
  private closed: Float32Array[][] = []

  push(piece: Float32Array) {
    const level = loudness(piece)
    this.noise = Math.min(this.noise, level)
    const speech = level > Math.max(HISS, this.noise * OVER_NOISE)
    this.voiced ||= speech
    this.silent = speech ? 0 : this.silent + piece.length
    this.open.push(piece)
    this.samples += piece.length
    const pause = this.silent >= PAUSE_S * RATE
    if (this.samples >= MAX_S * RATE || (this.samples >= MIN_S * RATE && pause)) this.close()
  }

  /** Ends the open part (at the end of the dictation). */
  close() {
    if (this.voiced) this.closed.push(this.open)
    this.open = []
    this.samples = 0
    this.voiced = false
  }

  /** The next finished part, once. */
  next() { return this.closed.shift() }

  /** The part being spoken; undefined while nothing was said in it. */
  current() { return this.voiced ? [...this.open] : undefined }
}

/** 16 bit mono WAV. */
export function wav(pieces: Float32Array[]): Uint8Array<ArrayBuffer> {
  const samples = pieces.reduce((n, p) => n + p.length, 0)
  const view = new DataView(new ArrayBuffer(44 + samples * 2))
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, samples * 2, true)
  let at = 44
  for (const piece of pieces) for (const x of piece) { view.setInt16(at, Math.max(-1, Math.min(1, x)) * 0x7fff, true); at += 2 }
  return new Uint8Array(view.buffer)
}
