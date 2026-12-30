// Settings → Devices (ADR 0048) in the demo: the list (this device, expiring and expired ones), pairing with a
// QR code, countdown, cancel and the live switch to "paired" (the demo's made-up tablet redeems the code after
// a few seconds), renaming, removing one device, all others and this device (ends on the pairing screen), and
// how the section degrades: an older backend, AGENTBOX_UI_PAIRING=host, proxy mode, remote access off.
// With SHOTS_DIR set the last tests write $SHOTS_DIR/devices-<state>-<form>-<scheme>-<project>.png.
import { expect, test, type Browser, type Page } from '@playwright/test'

declare const process: { env: Record<string, string | undefined> }
const SHOTS = process.env.SHOTS_DIR

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

/**
 * The confirmations are the app's own dialog (RN Modal with animationType="fade" on desktop, the bottom sheet on
 * phones), never window.confirm. The fade runs about 300 ms, also with reduced motion, and toBeVisible() does not
 * look at opacity: wait until the dialog and everything above it are fully opaque and it sits in the viewport.
 */
async function shown(page: Page, testId: string) {
  const el = page.getByTestId(testId)
  await expect(el).toBeVisible()
  await expect(el).toBeInViewport()
  await page.waitForFunction((id) => {
    let node = document.querySelector(`[data-testid="${id}"]`)
    if (!node) return false
    for (; node; node = node.parentElement) if (getComputedStyle(node).opacity !== '1') return false
    return true
  }, testId)
  return el
}

const openDevices = async (page: Page, query = '') => {
  await page.goto(`/demo?settings=devices${query}`)
  await expect(page.getByTestId('settings-section-devices')).toBeVisible()
}

test('desktop: the list says what each device is; pairing shows a QR code and copies the link', async ({ page }) => {
  await openDevices(page, '&devices=waiting')
  const list = page.getByTestId('settings-devices')
  await expect(list.getByTestId('device-demo-this')).toContainText('Dieses Gerät')
  await expect(list.getByTestId('device-demo-phone')).toContainText('von unterwegs')
  await expect(list.getByTestId('device-demo-phone')).toContainText('zuletzt 5 min')
  await expect(list.getByTestId('device-demo-ipad')).toContainText('Läuft bald ab')
  // Sliding expiry: use extends the access, and the list says so.
  await expect(list.getByTestId('device-demo-ipad')).toContainText('wenn es bis dahin nicht genutzt wird')
  await expect(list.getByTestId('device-demo-phone')).toContainText('Nutzung verlängert')
  await expect(list.getByTestId('device-expired-demo-old')).toBeVisible()
  await expect(list.getByTestId('device-demo-old')).toContainText('abgelaufen am')
  // The nav entry sits in the same shell as the other sections.
  await expect(page.getByTestId('settings-nav-devices')).toHaveAttribute('aria-selected', 'true')

  await page.getByTestId('devices-pair').click()
  const view = page.getByTestId('pairing-view')
  await expect(view.getByTestId('pairing-qr')).toBeVisible()
  await expect(view.getByTestId('pairing-countdown')).toHaveText(/Noch (9:5\d|10:00) gültig/)
  await expect(view.getByTestId('pairing-link')).toContainText('https://agentbox.example/#')
  // The share sheet where the browser has one (Safari), else copy only.
  const canShare = await page.evaluate(() => typeof navigator.share === 'function')
  await expect(view.getByTestId('pairing-share')).toHaveCount(canShare ? 1 : 0)
  await view.getByTestId('pairing-copy').click()
  await expect(page.getByText('Kopiert')).toBeVisible()
})

test('desktop: once a device redeems the code, the view switches to paired live', async ({ page }) => {
  await openDevices(page)
  const list = page.getByTestId('settings-devices')
  await page.getByTestId('devices-pair').click()
  const view = page.getByTestId('pairing-view')
  // The made-up tablet redeems the code: the view switches by itself, the list has it.
  await expect(view.getByTestId('pairing-success')).toContainText('„Tablet in der Küche“ ist jetzt verbunden.', { timeout: 10_000 })
  await view.getByTestId('pairing-done').click()
  await expect(view).toBeHidden()
  await expect(list).toContainText('Tablet in der Küche')
})

test('desktop: cancelling a code closes the view and nothing gets paired', async ({ page }) => {
  await openDevices(page)
  await page.getByTestId('devices-pair').click()
  await expect(page.getByTestId('pairing-qr')).toBeVisible()
  await page.getByTestId('pairing-cancel').click()
  await expect(page.getByTestId('pairing-view')).toBeHidden()
  await page.waitForTimeout(7000)
  await expect(page.getByTestId('settings-devices')).not.toContainText('Tablet in der Küche')
  // Esc closes it too.
  await page.getByTestId('devices-pair').click()
  await expect(page.getByTestId('pairing-qr')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pairing-view')).toBeHidden()
})

test('desktop: rename (trimmed, not empty), remove one with its name in the dialog, remove all others', async ({ page }) => {
  await openDevices(page)
  await page.getByTestId('device-rename-demo-ipad').click()
  const input = page.getByTestId('device-rename-input')
  await expect(input).toHaveValue('iPad · Agentbox app')
  await input.fill('   ')
  await expect(page.getByTestId('device-rename-save')).toBeDisabled()
  await input.fill('  iPad im   Wohnzimmer ')
  await page.getByTestId('device-rename-save').click()
  await expect(page.getByTestId('device-rename-dialog')).toBeHidden()
  await expect(page.getByTestId('device-demo-ipad')).toContainText('iPad im Wohnzimmer')

  let confirms = 0
  page.on('dialog', (d) => { confirms++; void d.dismiss() }) // a browser confirm() would land here
  await page.getByTestId('device-remove-demo-phone').click()
  const dialog = await shown(page, 'device-confirm')
  await expect(dialog).toContainText('„Pixel 8 · Agentbox app“ entfernen?')
  await expect(dialog).toContainText('verliert sofort den Zugriff')
  await page.getByTestId('device-confirm-yes').click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('device-demo-phone')).toHaveCount(0)

  await page.getByTestId('devices-remove-others').click()
  await shown(page, 'device-confirm')
  await expect(dialog).toContainText('Alle anderen Geräte entfernen?')
  await expect(dialog).toContainText('2 Geräte verlieren sofort den Zugriff. Nur dieses Gerät bleibt verbunden.')
  await page.getByTestId('device-confirm-yes').click()
  await expect(page.getByTestId('settings-devices').locator('[data-testid^="device-demo-"]')).toHaveCount(1)
  await expect(page.getByTestId('devices-remove-others')).toHaveCount(0)

  await page.getByTestId('device-remove-demo-this').click()
  await shown(page, 'device-confirm')
  await expect(dialog).toContainText('Dieses Gerät entfernen?')
  await page.getByTestId('device-confirm-no').click()
  await expect(dialog).toBeHidden()
  expect(confirms).toBe(0)
})

test('desktop: Connection links to Devices', async ({ page }) => {
  await page.goto('/demo?settings=connection')
  await page.getByTestId('connection-open-devices').click()
  await expect(page.getByTestId('settings-section-devices')).toBeVisible()
})

test('degrades: older backend, host-only pairing, proxy mode, remote access off or offline', async ({ page }) => {
  await openDevices(page, '&devices=old')
  await expect(page.getByTestId('devices-pair-row')).toContainText('Aktualisiere es')
  await expect(page.getByTestId('devices-pair')).toHaveCount(0)
  await expect(page.getByTestId('device-rename-demo-phone')).toHaveCount(0)
  await expect(page.getByTestId('device-demo-phone')).toBeVisible()
  await expect(page.getByTestId('device-demo-phone')).not.toContainText('Nutzung verlängert') // older backends do not renew

  await openDevices(page, '&devices=host')
  await expect(page.getByTestId('devices-pair-row')).toContainText('AGENTBOX_UI_PAIRING=host')
  await expect(page.getByTestId('devices-pair')).toHaveCount(0)
  await expect(page.getByTestId('device-rename-demo-phone')).toBeVisible()

  await openDevices(page, '&devices=proxy')
  await expect(page.getByTestId('devices-proxy')).toContainText('Geräte verwaltet der Proxy')
  await expect(page.getByTestId('devices-proxy-open')).toBeVisible()

  await openDevices(page, '&devices=off')
  await expect(page.getByTestId('devices-pair-row')).toContainText('--remote iroh')
  await expect(page.getByTestId('devices-pair')).toHaveCount(0)

  await openDevices(page, '&devices=offline')
  await expect(page.getByTestId('devices-pair-row')).toContainText('nicht online')
  await expect(page.getByTestId('devices-pair')).toBeDisabled()
})

test('phone: Devices from the Settings list; pairing in the bottom sheet; removing this device ends on the sign-in page', async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL)
  await page.goto('/demo?settings=devices')
  await expect(page.getByTestId('settings-screen-devices')).toBeVisible()
  await page.getByTestId('devices-pair').click()
  const sheet = page.getByTestId('pairing-view')
  await expect(sheet.getByTestId('pairing-qr')).toBeVisible()
  const box = (await sheet.getByTestId('pairing-qr').boundingBox())!
  expect(box.width).toBeGreaterThan(200)
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  await sheet.getByTestId('pairing-cancel').click()
  await expect(sheet).toBeHidden()

  await page.getByTestId('device-remove-demo-this').click()
  const dialog = await shown(page, 'device-confirm')
  await expect(dialog).toContainText('Dieses Gerät entfernen?')
  await expect(dialog).toContainText('das Gerät, das du gerade benutzt')
  await page.getByTestId('device-confirm-yes').click()
  await expect(page).toHaveURL(/\/signin/)
  await ctx.close()
})

test.describe('screenshots', () => {
  test.skip(!SHOTS, 'SHOTS_DIR not set')
  for (const scheme of ['light', 'dark'] as const) {
    test(`devices screens (${scheme})`, async ({ browser, baseURL }, info) => {
      const project = info.project.name
      const shot = (page: Page, state: string, form: string) => page.screenshot({ path: `${SHOTS}/devices-${state}-${form}-${scheme}-${project}.png` })
      // Desktop 1440
      const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme: scheme, reducedMotion: 'reduce' })
      const d = await desk.newPage()
      await openDevices(d)
      await expect(d.getByTestId('device-demo-old')).toBeVisible()
      await shot(d, 'list', 'desktop')
      await d.getByTestId('devices-pair').click()
      await expect(d.getByTestId('pairing-qr')).toBeVisible()
      await shot(d, 'pairing', 'desktop')
      await expect(d.getByTestId('pairing-success')).toBeVisible({ timeout: 10_000 })
      await shot(d, 'success', 'desktop')
      await d.getByTestId('pairing-done').click()
      await d.getByTestId('device-remove-demo-phone').click()
      await shown(d, 'device-confirm')
      await shot(d, 'remove', 'desktop')
      await d.getByTestId('device-confirm-no').click()
      await expect(d.getByTestId('device-confirm')).toBeHidden()
      await d.getByTestId('devices-remove-others').click()
      await shown(d, 'device-confirm')
      await shot(d, 'remove-others', 'desktop')
      await d.getByTestId('device-confirm-no').click()
      await expect(d.getByTestId('device-confirm')).toBeHidden()
      await d.getByTestId('device-remove-demo-this').click()
      await shown(d, 'device-confirm')
      await shot(d, 'remove-self', 'desktop')
      await desk.close()
      // Phone 390
      const { ctx, page: p } = await phone(browser, baseURL, scheme)
      await p.goto('/demo?settings=devices')
      await expect(p.getByTestId('device-demo-old')).toBeVisible()
      await shot(p, 'list', 'phone')
      await p.getByTestId('devices-pair').click()
      await expect(p.getByTestId('pairing-qr')).toBeVisible()
      await p.waitForTimeout(400)
      await shot(p, 'pairing', 'phone')
      await expect(p.getByTestId('pairing-success')).toBeVisible({ timeout: 10_000 })
      await p.waitForTimeout(300)
      await shot(p, 'success', 'phone')
      await p.getByTestId('pairing-done').click()
      await expect(p.getByTestId('pairing-view')).toBeHidden()
      await p.getByTestId('device-remove-demo-phone').click()
      await shown(p, 'device-confirm')
      await p.waitForTimeout(400) // the sheet slides up
      await shot(p, 'remove', 'phone')
      await ctx.close()
    })
  }
})
