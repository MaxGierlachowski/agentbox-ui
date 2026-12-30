// Live dictation in the composer (lib/dictation.web.ts): the words appear in the field while they are
// spoken and stay there to be edited and sent. Where the recognizer refuses, ends at once or does not
// exist, Hermes' speech to text fills the field instead (lib/hermes-dictation.ts). The browser's recognizer
// is replaced by a fake that the test speaks through; microphone and recorder are fakes too. With SHOTS_DIR set, screenshots while
// dictating at 1440×900 and 390×844: $SHOTS_DIR/<project>-<size>-dictation.png.
import { expect, test, type Page } from '@playwright/test'

import { fakeSpeech, speak } from './fake-speech'

const SHOTS = process.env.SHOTS_DIR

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

test('car mode keeps a long take editable and waits for an explicit send', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await fakeSpeech(page, 'works')
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  await page.goto('/demo?places=1&dialog=new-chat')
  const dictate = page.getByRole('button', { name: 'Diktieren', exact: true })
  const send = page.getByRole('button', { name: 'Senden', exact: true })
  await expect(dictate).toBeVisible()
  await expect(field(page)).not.toBeFocused()
  await expect(send).toBeDisabled()
  const bounds = await dictate.boundingBox()
  expect(bounds?.height).toBe(96)
  expect((await send.boundingBox())?.y).toBe((bounds?.y ?? 0) + 108)
  await field(page).fill('Bitte')
  await dictate.click()
  const stop = page.getByRole('button', { name: 'Diktat beenden' })
  await expect(stop).toBeVisible()
  expect(await stop.boundingBox()).toEqual(bounds)
  await expect(send).toBeDisabled()
  await expect(page.getByTestId('chat-project')).toBeDisabled()
  const spoken = 'den Bericht prüfen und die wichtigsten Änderungen zusammenfassen. '.repeat(12).trim()
  await speak(page, [[spoken, false]])
  await expect(field(page)).toHaveValue('Bitte ' + spoken)
  const hidden = () => field(page).evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)
  await expect.poll(hidden).toBeLessThan(2)
  await stop.click()
  await expect(field(page)).toBeEditable()
  await expect.poll(hidden).toBeLessThan(2)
  await field(page).fill('Bericht prüfen')
  await field(page).press('Enter')
  await expect(field(page)).toBeEditable()
  await send.click()
  await expect(page.getByText('Bericht prüfen', { exact: true }).last()).toBeVisible()
})

test('car mode closes during final transcription without replacing the draft', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await fakeSpeech(page, 'missing')
  await page.addInitScript(() => {
    localStorage.setItem('hk_car_mode', '1')
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob) {
      if (!blob.type.startsWith('audio/')) return read.call(this, blob)
      window.addEventListener('finishTake', () => read.call(this, blob), { once: true })
    }
  })
  await page.goto('/demo?dialog=new-chat')
  await field(page).fill('Entwurf')
  await page.getByRole('button', { name: 'Diktieren' }).click()
  await page.getByRole('button', { name: 'Diktat beenden' }).click()
  await expect(page.getByRole('button', { name: 'Wird transkribiert …' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Senden' })).toBeDisabled()
  await page.getByRole('button', { name: 'Schließen' }).click()
  await page.getByRole('button', { name: 'Neuer Chat' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('finishTake')))
  await expect(field(page)).toHaveValue('Entwurf')
  await page.getByRole('button', { name: 'Schließen' }).click()
  await page.getByRole('button', { name: 'Neuer Chat' }).click()
  await expect(field(page)).toHaveValue('Entwurf')
})

test('ordinary chat can stop server dictation after switching tabs', async ({ page }) => {
  await fakeSpeech(page, 'missing')
  await page.goto('/demo?tab=chat')
  await page.getByLabel('Diktieren').click()
  await expect(page.getByLabel('Diktat beenden')).toBeVisible()
  await page.getByTestId('tab-board').click()
  await expect(field(page)).toHaveCount(0)
  await page.getByTestId('tab-chat').click()
  await page.getByLabel('Diktat beenden').click()
  await expect(field(page)).toBeEditable()
  await expect(field(page)).toHaveValue(HEARD)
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
