// The microphone as 16 kHz mono in pieces of 100 ms, off the main thread (src/lib/recorder.web.ts).
const RATE = 16000

class Pcm extends AudioWorkletProcessor {
  piece = new Float32Array(RATE / 10)
  filled = 0
  sum = 0
  count = 0
  position = 0

  process([input]) {
    for (const sample of input[0] ?? []) {
      // The mean of the samples that fall on one output sample.
      this.sum += sample
      this.count++
      this.position += RATE
      if (this.position < sampleRate) continue
      this.position -= sampleRate
      this.piece[this.filled++] = this.sum / this.count
      this.sum = this.count = 0
      if (this.filled < this.piece.length) continue
      this.port.postMessage(this.piece)
      this.filled = 0
    }
    return true
  }
}
registerProcessor('pcm', Pcm)
