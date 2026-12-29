import type { Page } from '@playwright/test'

type Speak = { results: [string, boolean][] }

export async function fakeSpeech(page: Page, mode: 'works' | 'refused' | 'silent' | 'aborted' | 'missing') {
  await page.addInitScript((mode) => {
    const w = window as unknown as Record<string, unknown>
    // A microphone and a recorder that need no audio device (WebKit's test build has none).
    const stream = { getTracks: () => [{ stop() {} }] }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream } })
    class FakeMediaRecorder {
      static isTypeSupported = (type: string) => type.startsWith('audio/webm')
      state = 'inactive'
      mimeType = 'audio/webm'
      ondataavailable: ((e: unknown) => void) | null = null
      onstop: (() => void) | null = null
      onerror: ((e: unknown) => void) | null = null
      timer: ReturnType<typeof setInterval> | undefined
      chunk() { this.ondataavailable?.({ data: new Blob([new Uint8Array(2000)], { type: 'audio/webm' }) }) }
      start() { this.state = 'recording'; this.timer = setInterval(() => this.chunk(), 250) }
      stop() {
        clearInterval(this.timer)
        this.state = 'inactive'
        this.chunk()
        this.onstop?.()
      }
    }
    w.MediaRecorder = FakeMediaRecorder
    delete w.SpeechRecognition
    delete w.webkitSpeechRecognition
    if (mode === 'missing') return
    class FakeRecognizer {
      lang = ''
      continuous = false
      interimResults = false
      onresult: ((e: unknown) => void) | null = null
      onerror: ((e: unknown) => void) | null = null
      onend: (() => void) | null = null
      start() {
        w.__recognizer = this
        w.__starts = ((w.__starts as number) || 0) + 1
        if (mode === 'refused') setTimeout(() => { this.onerror?.({ error: 'service-not-allowed' }); this.onend?.() }, 50)
        // The macOS WebView: ends right away, without an error.
        if (mode === 'silent') setTimeout(() => this.onend?.(), 50)
        // Or reports it as aborted.
        if (mode === 'aborted') setTimeout(() => { this.onerror?.({ error: 'aborted' }); this.onend?.() }, 50)
      }
      // The browser's results list: every part of the session, each with its best alternative.
      speak({ results }: Speak) {
        const list = results.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }))
        this.onresult?.({ results: list, resultIndex: 0 })
      }
      stop() { setTimeout(() => this.onend?.(), 20) }
      abort() { this.onend?.() }
    }
    w.webkitSpeechRecognition = FakeRecognizer
  }, mode)
}

export const speak = (page: Page, results: [string, boolean][]) =>
  page.evaluate((results) => (window as unknown as { __recognizer: { speak(s: Speak): void } }).__recognizer.speak({ results }), results)
