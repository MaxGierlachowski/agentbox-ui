import { fakeSpeech } from './fake-speech'
import { expect, test, type Page } from '@playwright/test'

async function localVoice(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} })
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [{ lang: 'de', localService: true }] } })
  })
}

const display = { width: 773, height: 601 }
const desktop = { width: 1440, height: 900 }
const shots = process.env.SHOTS_DIR
async function capture(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}/${page.viewportSize()?.width}-${name}.png` })
}

for (const viewport of [display, desktop]) {
  test.describe('browser at ' + viewport.width, () => {
    test.use({ viewport, locale: 'en-US' })
    test('appearance switches in place and the browser remembers the choice', async ({ page }) => {
      await localVoice(page)
      await page.goto('/demo?settings=general')
      const toggle = page.getByTestId('car-mode')
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByRole('tab', { name: 'Browser first' })).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('tab', { name: 'Always Agentbox' })).toBeVisible()
      await expect(page.getByRole('tab', { name: 'Local', exact: true })).toHaveAttribute('aria-selected', 'true')
      await page.goto('/demo?places=1')
      await expect(page.getByRole('tab', { name: /^Waiting/ })).toHaveAttribute('aria-selected', 'true')
      await capture(page, 'board')
      const start = page.getByRole('button', { name: 'New chat', exact: true })
      await start.click()
      const field = page.getByRole('textbox', { name: 'Message' })
      await expect(field).toBeEditable()
      await expect(field).not.toBeFocused()
      await capture(page, 'new')
      await field.fill('Review the report')
      await page.getByRole('button', { name: 'More', exact: true }).last().click()
      await page.getByRole('switch', { name: 'Create without starting' }).click()
      await page.getByRole('button', { name: 'Done', exact: true }).last().click()
      await expect(field).toHaveValue('Review the report')
      await page.getByRole('button', { name: 'Create draft' }).click()
      await expect(page.getByText('Review the report', { exact: true }).last()).toBeVisible()
      await page.goto('/demo?settings=general')
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
      await page.goto('/demo')
      await expect(page.locator('html')).not.toHaveAttribute('data-car', '')
      await expect(page.getByText('Agentbox', { exact: true }).first()).toBeVisible()
      await capture(page, 'ordinary')
      await page.getByText('New chat', { exact: true }).first().click()
      await expect(page.locator('textarea:visible').first()).toBeVisible()
      await expect(page.getByRole('button', { name: 'Dictate' }).last()).not.toHaveCSS('height', '96px')
    })
  })
}

test('speech only uses the matching local voice, switches between answers and stops on page hide', async ({ page }) => {
  await page.setViewportSize(display)
  await page.addInitScript(() => {
    localStorage.setItem('hk_car_mode', '1')
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { constructor(public text: string) {} } })
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'de', localService: false }, { lang: 'de-DE', localService: true }, { lang: 'en', localService: true }],
      speak: (sentence: SpeechSynthesisUtterance) => { document.title = sentence.voice?.localService ? 'local' : 'remote' },
      cancel: () => { document.title = 'stopped' },
    } })
  })
  await page.goto('/demo?thread=demo-site')
  const read = page.getByRole('button', { name: 'Vorlesen', exact: true })
  const stop = page.getByRole('button', { name: 'Vorlesen stoppen' })
  await read.first().click()
  await expect(page).toHaveTitle('local')
  await expect(stop).toHaveCount(1)
  await read.last().click()
  await expect(stop).toHaveCount(1)
  await stop.click()
  await expect(page).toHaveTitle('stopped')
  await read.last().click()
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await expect(stop).toHaveCount(0)
  await expect(page).toHaveTitle('stopped')
})

test('resolving a permission leaves the next request behind a separate action', async ({ page }) => {
  await page.setViewportSize(display)
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  await page.goto('/demo?tab=inbox&plugins=off')
  const inbox = page.getByTestId('inbox-open')
  await expect(inbox.getByText('Weitere Berechtigungen')).toBeVisible()
  await expect(inbox.getByText('Immer erlauben')).toBeVisible()
  await inbox.getByRole('button', { name: 'Ablehnen', exact: true }).click()
  await expect(inbox.getByText('Anfrage abgeschlossen')).toBeVisible()
  await expect(inbox.getByText('Überspringen')).toHaveCount(0)
  await inbox.getByText('Nächste Anfrage').click()
  await expect(inbox.getByText('Überspringen')).toBeVisible()
})

test('car mode keeps the tab registry, search commands and a scrollable keyboard layout', async ({ page }) => {
  await page.setViewportSize(display)
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  await page.goto('/demo?places=1')
  await page.getByRole('button', { name: 'Mehr', exact: true }).first().click()
  const sheet = page.getByTestId('car-more')
  for (const label of ['Chat', 'Skills & MCPs', 'Artefakte']) await expect(sheet.getByText(label, { exact: true })).toBeVisible()
  await sheet.getByText('Skills & MCPs', { exact: true }).click()
  await expect(sheet).toHaveCount(0)
  await page.getByRole('button', { name: 'Suche', exact: true }).click()
  await page.getByRole('button', { name: /Neuer Chat.*⌘N/ }).click()
  const field = page.getByRole('textbox', { name: 'Nachricht' })
  await field.fill('Nachricht prüfen')
  await page.setViewportSize({ ...display, height: 330 })
  const send = page.getByRole('button', { name: 'Senden', exact: true })
  await send.scrollIntoViewIfNeeded()
  await expect(send).toBeInViewport({ ratio: 0.99 })
  await page.setViewportSize(display)
  await expect(field).toHaveValue('Nachricht prüfen')
})

test('switching modes keeps an ordinary desktop draft', async ({ page }) => {
  await page.goto('/demo?dialog=new-chat')
  const field = page.locator('textarea:visible').first()
  await field.fill('Bericht prüfen')
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await page.getByTestId('header-settings').click()
  await page.getByText('Allgemein', { exact: true }).first().click()
  await page.getByTestId('car-mode').click()
  await page.getByRole('button', { name: 'Neuer Chat', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Nachricht' })).toHaveValue('Bericht prüfen')
})

test('voice settings persist and always using Agentbox skips a working browser recognizer', async ({ page }) => {
  await page.setViewportSize(display)
  await fakeSpeech(page, 'works')
  await localVoice(page)
  await page.goto('/demo?settings=general')
  await page.getByTestId('car-mode').click()
  await page.getByRole('tab', { name: 'Immer Agentbox' }).click()
  await page.getByTestId('setting-read-aloud').getByRole('tab', { name: 'Aus' }).click()
  await page.goto('/demo?settings=general')
  await expect(page.getByTestId('local-speech')).toHaveAttribute('aria-selected', 'false')
  await expect(page.getByRole('tab', { name: 'Immer Agentbox' })).toHaveAttribute('aria-selected', 'true')
  await page.getByTestId('local-speech').scrollIntoViewIfNeeded()
  await capture(page, 'voice-settings')
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Neuer Chat', exact: true }).click()
  await page.getByRole('button', { name: 'Diktieren', exact: true }).click()
  await page.getByRole('button', { name: 'Diktat beenden', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Nachricht' })).toHaveValue(/^(Bitte fass den Bericht kurz zusammen|Please summarise the report briefly)$/)
  expect(await page.evaluate(() => '__starts' in window)).toBe(false)
  await page.goto('/demo?settings=general')
  await page.getByRole('tab', { name: 'Zuerst Browser' }).click()
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Neuer Chat', exact: true }).click()
  await page.getByRole('button', { name: 'Diktieren', exact: true }).click()
  await expect.poll(() => page.evaluate(() => '__starts' in window)).toBe(true)
})

test('dictation choice follows changes from another tab', async ({ page, context }) => {
  await page.goto('/demo?settings=general')
  const other = await context.newPage()
  await other.goto('/demo?settings=general')
  const host = page.getByRole('tab', { name: 'Immer Agentbox' })
  await expect(host).toHaveAttribute('aria-selected', 'false')
  await other.getByRole('tab', { name: 'Immer Agentbox' }).click()
  await expect(host).toHaveAttribute('aria-selected', 'true')
  await other.getByRole('tab', { name: 'Zuerst Browser' }).click()
  await expect(host).toHaveAttribute('aria-selected', 'false')
  await other.close()
})

test('car mode keeps the board and inbox read-only for a viewer', async ({ page }) => {
  await page.setViewportSize(display)
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  await page.goto('/demo?tab=board&backend=99.0.0&team=1&as=viewer')
  await page.getByRole('button', { name: /^Inbox/ }).first().click()
  await expect(page.getByTestId('inbox-others')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Neuer Chat' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Einmal erlauben' })).toHaveCount(0)
})
