// Live dictation in the composer (lib/dictation.web.ts): the words appear in the field while they are
// spoken and stay there to be edited and sent. Where the recognizer refuses or does not exist, the
// microphone records a voice message as before. The browser's recognizer is replaced by a fake that the
// test speaks through; microphone and recorder are fakes too. With SHOTS_DIR set, screenshots while
// dictating at 1440×900 and 390×844: $SHOTS_DIR/<project>-<size>-dictation.png.
import { expect, test, type Page } from '@playwright/test'

const SHOTS = process.env.SHOTS_DIR

type Speak = { results: [string, boolean][] }

async function fakeSpeech(page: Page, mode: 'works' | 'refused' | 'silent' | 'missing') {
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
      start() { this.state = 'recording' }
      stop() {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob([new Uint8Array(2000)], { type: 'audio/webm' }) })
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
        if (mode === 'refused') setTimeout(() => { this.onerror?.({ error: 'service-not-allowed' }); this.onend?.() }, 50)
        // The macOS WebView: ends right away, without an error.
        if (mode === 'silent') setTimeout(() => this.onend?.(), 50)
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

test('desktop: a refused recognizer falls back to recording a voice message', async ({ page }) => {
  await fakeSpeech(page, 'refused')
  await openThread(page)
  await page.getByLabel('Diktieren').filter({ visible: true }).click()
  await expect(page.getByText('Live-Diktat ist hier nicht verfügbar (service-not-allowed), Sprachnachricht wird aufgenommen')).toBeVisible()
  await expect(page.getByText(/Aufnahme läuft/)).toBeVisible()
  // From now on the microphone records voice messages.
  await page.getByText('Verwerfen').click()
  await expect(page.getByLabel('Sprachnachricht').filter({ visible: true })).toBeVisible()
  await expect(page.getByLabel('Diktieren').filter({ visible: true })).toHaveCount(0)
})

test('desktop: a recognizer that ends at once without a word (macOS WebView) falls back to a voice message', async ({ page }) => {
  await fakeSpeech(page, 'silent')
  await openThread(page)
  await page.getByLabel('Diktieren').filter({ visible: true }).click()
  await expect(page.getByText('Live-Diktat ist hier nicht verfügbar (sofort beendet), Sprachnachricht wird aufgenommen')).toBeVisible()
  await expect(page.getByText(/Aufnahme läuft/)).toBeVisible()
})

test('desktop: without a recognizer (Firefox) the microphone records a voice message', async ({ page }) => {
  await fakeSpeech(page, 'missing')
  await openThread(page)
  await expect(page.getByLabel('Diktieren').filter({ visible: true })).toHaveCount(0)
  await page.getByLabel('Sprachnachricht').filter({ visible: true }).click()
  await expect(page.getByText(/Aufnahme läuft/)).toBeVisible()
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
