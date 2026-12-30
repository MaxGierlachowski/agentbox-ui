// Live dictation in the composer (lib/dictation.web.ts): the words appear in the field while they are
// spoken and stay there to be edited and sent. Where the recognizer refuses, ends at once or does not
// exist, Hermes' speech to text fills the field instead (lib/hermes-dictation.ts). The browser's recognizer
// is replaced by a fake that the test speaks through; microphone and recorder are fakes too. With SHOTS_DIR set, screenshots while
// dictating at 1440×900 and 390×844: $SHOTS_DIR/<project>-<size>-dictation.png.
import { expect, test, type Page } from '@playwright/test'

const SHOTS = process.env.SHOTS_DIR

type Speak = { results: [string, boolean][] }

async function fakeSpeech(page: Page, mode: 'works' | 'refused' | 'silent' | 'aborted' | 'missing') {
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

const speak = (page: Page, results: [string, boolean][]) =>
  page.evaluate((results) => (window as unknown as { __recognizer: { speak(s: Speak): void } }).__recognizer.speak({ results }), results)

async function openThread(page: Page) {
  await page.goto('/demo?thread=demo-files')
  await expect(page.getByText('q3-report.pdf').first()).toBeVisible()
}
const field = (page: Page) => page.locator('textarea').filter({ visible: true })

test('desktop: spoken words appear in the field while dictating and stay there to send', async ({ page }) => {
  await fakeSpeech(page, 'works')
  await openThread(page)
  await field(page).fill('Kurz:')
  await page.getByLabel('Diktieren').filter({ visible: true }).click()
  await expect(page.getByLabel('Diktat beenden').filter({ visible: true })).toBeVisible()
  await speak(page, [['bitte den Bericht', false]])
  await expect(field(page)).toHaveValue('Kurz: bitte den Bericht')
  await speak(page, [['Bitte den Bericht', true], ['bis Freitag', false]])
  await expect(field(page)).toHaveValue('Kurz: Bitte den Bericht bis Freitag')
  await expect(field(page)).not.toBeEditable()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-desktop-dictation.png` })
  await page.getByLabel('Diktat beenden').filter({ visible: true }).click()
  await expect(page.getByLabel('Diktieren').filter({ visible: true })).toBeVisible()
  await expect(field(page)).toBeEditable()
  await expect(field(page)).toHaveValue('Kurz: Bitte den Bericht bis Freitag')
  await page.getByLabel('Senden').filter({ visible: true }).click()
  await expect(page.getByText('Kurz: Bitte den Bericht bis Freitag')).toBeVisible()
  await expect(field(page)).toHaveValue('')
})

// Without a usable recognizer, Hermes transcribes the recording so far every few seconds (the demo's speech
// to text always hears the same sentence).
const HEARD = /^(Bitte fass den Bericht kurz zusammen|Please summarise the report briefly)$/
async function hermesDictates(page: Page) {
  await page.getByLabel('Diktieren').filter({ visible: true }).click()
  await expect(page.getByLabel('Diktat beenden').filter({ visible: true })).toBeVisible()
  await expect(field(page)).toHaveValue(HEARD, { timeout: 8000 })
  await page.getByLabel('Diktat beenden').filter({ visible: true }).click()
  await expect(page.getByLabel('Diktieren').filter({ visible: true })).toBeVisible()
  await expect(field(page)).toHaveValue(HEARD)
  await expect(field(page)).toBeEditable()
}

test('desktop: a refused recognizer hands over to Hermes, whose text appears while speaking', async ({ page }) => {
  await fakeSpeech(page, 'refused')
  await openThread(page)
  await hermesDictates(page)
})

test('desktop: a recognizer that ends at once without a word (macOS with Dictation off) hands over to Hermes', async ({ page }) => {
  await fakeSpeech(page, 'silent')
  await openThread(page)
  await hermesDictates(page)
  // The next take goes to Hermes directly.
  await page.getByLabel('Senden').filter({ visible: true }).click()
  await expect(field(page)).toHaveValue('')
  await hermesDictates(page)
})

test('desktop: a recognizer that reports "aborted" at once (WebKit) hands over to Hermes', async ({ page }) => {
  await fakeSpeech(page, 'aborted')
  await openThread(page)
  await hermesDictates(page)
  await page.getByLabel('Senden').filter({ visible: true }).click()
  await expect(field(page)).toHaveValue('')
  await hermesDictates(page)
  expect(await page.evaluate(() => (window as unknown as { __starts?: number }).__starts)).toBe(1)
})

test('desktop: without a recognizer (Firefox) Hermes transcribes', async ({ page }) => {
  await fakeSpeech(page, 'missing')
  await openThread(page)
  await hermesDictates(page)
})

test('phone: the pill keeps the field visible and fills it while dictating', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await fakeSpeech(page, 'works')
  await openThread(page)
  await page.getByLabel('Diktieren').filter({ visible: true }).tap()
  await speak(page, [['Kannst du die Rechnung von gestern', true], ['an Anna schicken', false]])
  await expect(field(page)).toHaveValue('Kannst du die Rechnung von gestern an Anna schicken')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-phone-dictation.png` })
  await page.getByLabel('Diktat beenden').filter({ visible: true }).tap()
  await expect(field(page)).toBeEditable()
  await ctx.close()
})

// The real recorder and audio worklet with a tone as the voice (Chromium: WebKit's test build has no audio).
test('without a recognizer the box gets the open part of the take as WAV, not the whole recording', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium')
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    delete w.SpeechRecognition
    delete w.webkitSpeechRecognition
    const getUserMedia = async () => {
      const audio = new AudioContext()
      const voice = audio.createOscillator()
      const out = audio.createMediaStreamDestination()
      voice.connect(out)
      voice.start(audio.currentTime + 0.3)
      return out.stream
    }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
    const sent: { type: string; size: number }[] = (w.__sent = [])
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob) { sent.push({ type: blob.type, size: blob.size }); return read.call(this, blob) }
  })
  await openThread(page)
  await hermesDictates(page)
  const sent = await page.evaluate(() => (window as unknown as { __sent: { type: string; size: number }[] }).__sent)
  expect(sent[0].type).toBe('audio/wav')
  expect(sent[0].size).toBeGreaterThan(44)
  // A short take: once more as a whole, as recorded.
  expect(sent.at(-1)?.type).toMatch(/^audio\/(webm|mp4)$/)
})

test('desktop: a long dictation keeps its last line in view', async ({ page }) => {
  await fakeSpeech(page, 'works')
  await openThread(page)
  await page.getByLabel('Diktieren').filter({ visible: true }).click()
  const spoken = 'Bitte den Bericht prüfen und die offenen Punkte zusammenfassen. '.repeat(40).trim()
  await speak(page, [[spoken, false]])
  await expect(field(page)).toHaveValue(spoken)
  await expect.poll(() => field(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2)
})
