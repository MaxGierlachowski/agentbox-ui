// Settings: on the desktop an area under the same header as Board and Inbox (sections on the left, the
// open one on the right, a plugin's settings in the same place), on a phone a list of sections with one
// screen each. Plugins: the list with gear and menu, installing from a ZIP or a URL in the demo (simulated:
// any package stages the fictional plugin "Lesezeichen"), the confirmation with what it asks for, update,
// errors and removing. With SHOTS_DIR set the last test writes
// $SHOTS_DIR/<screen>-<form>-<scheme>-<project>.png (desktop 1440×900, phone 390×844, light and dark).
// Node's Buffer (the app's tsconfig has no Node types; Playwright runs in Node).
declare const Buffer: { from(s: string, encoding?: string): never }
import { expect, test, type Browser, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

const ZIP = { name: 'bookmarks.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'binary') }

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

/** Picks a file in the install dialog's drop zone (the file dialog of the web build). */
async function pickZip(page: Page, file = ZIP) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('plugin-install-drop').click()
  await (await chooser).setFiles(file)
  await expect(page.getByTestId('plugin-install-file')).toHaveText(file.name)
}

test('usage: the total, what it went to and what used the most, for 7 or 30 days', async ({ page }) => {
  await page.goto('/demo?settings=usage')
  await expect(page.getByTestId('usage-total')).toContainText('$18.42')
  await expect(page.getByTestId('usage-total')).toContainText('Automationen')
  await expect(page.getByTestId('usage-top')).toContainText('$4.31')
  await page.getByText('7 Tage', { exact: true }).click()
  await expect(page.getByTestId('usage-total')).toContainText('$4.30')
})

/** Every settings page of 0.30.0 with what it offers: a rebuilt panel must not lose one (what each does: the spec of its page). */
const INVENTORY: Record<string, string[]> = {
  bot: ['einschalten', 'Selbstständigkeit', 'Modell in Chats', 'Modell im Hintergrund', 'Datenquellen', 'Worauf Ace achtet', 'Grenzen', 'Fragen an andere Agents', 'Profil und Gedächtnis', 'Skills von Ace', 'Grundregeln (eingebaut)', 'Regeln für Meldungen', 'Was Ace getan hat', 'Log'],
  memory: ['Über dich', 'Notizen', 'Hinzufügen'],
  automations: ['Morgenüberblick', 'Neue Automation'],
  agents: ['Profile', 'Neues Profil'],
  usage: ['30 Tage', 'Am meisten verbraucht'],
  general: ['Erscheinungsbild', 'Schriftgröße im Chat', 'Details öffnen'],
  accounts: ['Demo'],
  board: ['Zeitraum', 'Cron- und System-Chats zeigen'],
  projects: ['Projekte', 'Labels'],
  notifications: ['Test-Benachrichtigung', 'Push (Web Push)', 'Automationen: Meldungen', 'Automationen: Fehler', 'Nachrichten von Skripten', 'Plugins', 'Ace im Chat-Tab'],
  devices: ['Gekoppelte Geräte', 'Koppeln'],
  connection: ['Pfad', 'Backend (Gateway)', 'Dieses Gerät', 'Gekoppelte Geräte', 'Kopplung'],
  plugins: ['Plugin installieren'],
  about: ['Version', 'Lizenz', 'Einführung', 'Box updaten', 'Automatisch updaten', 'Was ist neu', 'Tastenkürzel'],
}
test('no setting got lost: every page is in the navigation with all its parts', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&places=1&bot=1&settings=overview`)
  for (const [section, parts] of Object.entries(INVENTORY)) {
    await page.getByTestId(`settings-nav-${section}`).click()
    for (const part of parts) await expect(page.getByTestId(`settings-section-${section}`).getByText(part).first(), `${section}: ${part}`).toBeVisible()
  }
})

test('what this device keeps stays after a reload: appearance, period, system chats, notifications', async ({ page }) => {
  await page.goto('/demo?settings=general')
  await page.getByTestId('setting-theme').getByText('Dunkel').click()
  await page.getByTestId('settings-nav-board').click()
  await page.getByTestId('setting-days').getByText('30 Tage').click()
  const system = page.getByTestId('setting-system')
  const before = await system.isChecked()
  await system.click()
  await page.getByTestId('settings-nav-notifications').click()
  const errors = page.getByRole('switch', { name: 'Automationen: Fehler' })
  await errors.click()
  await expect(errors).not.toBeChecked()

  await page.goto('/demo?settings=notifications')
  await expect(errors).not.toBeChecked()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByTestId('settings-nav-board').click()
  await expect(system).toBeChecked({ checked: !before })
  await expect(page.getByTestId('setting-days').getByRole('tab', { name: '30 Tage' })).toHaveAttribute('aria-selected', 'true')
})

test('the board leads to the projects, forgetting the connection to the sign-in page', async ({ page }) => {
  await page.goto('/demo?places=1')
  await page.getByTestId('project-switcher').filter({ visible: true }).click()
  await page.getByText('Projekte & Labels verwalten').click()
  await expect(page.getByTestId('settings-section-projects')).toBeVisible()
  await page.getByTestId('settings-nav-connection').click()
  await page.getByText('Demo beenden und anmelden').click()
  await expect(page).toHaveURL(/signin/)
})

test('desktop: Settings keep the app header; sections on the left; Esc and the tabs leave them', async ({ page }) => {
  await page.goto('/demo?enable=example')
  await page.getByTestId('header-settings').click()
  const shell = page.getByTestId('settings-shell')
  await expect(shell).toBeVisible()
  // The same header as the board: tabs, search, new chat.
  await expect(page.getByTestId('tab-board')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Neuer Chat' })).toBeVisible()
  await expect(page.getByTestId('settings-section-overview')).toBeVisible()
  await expect(page.getByTestId('settings-nav-overview')).toHaveAttribute('aria-selected', 'true')

  for (const s of ['general', 'board', 'notifications', 'connection', 'about', 'plugins'] as const) {
    await page.getByTestId(`settings-nav-${s}`).click()
    await expect(page.getByTestId(`settings-section-${s}`)).toBeVisible()
  }
  // A setting works in place: the board's period.
  await page.getByTestId('settings-nav-board').click()
  await page.getByTestId('setting-days').getByText('Alle', { exact: true }).click()

  // The gear opens a plugin's settings in the same place; Esc goes back one level, then closes.
  await page.getByTestId('settings-nav-plugins').click()
  await page.getByTestId('plugin-gear-example').click()
  await expect(page.getByTestId('plugin-settings-page')).toBeVisible()
  await expect(page.getByTestId('tab-board')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('plugins-section')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(shell).toBeHidden()
  await expect(page.getByText('New Task').filter({ visible: true })).toBeVisible()

  // ⌘, opens them, a tab closes them.
  await page.keyboard.press('ControlOrMeta+,')
  await expect(shell).toBeVisible()
  await page.getByTestId('tab-inbox').click()
  await expect(shell).toBeHidden()
  await expect(page.getByTestId('automation-group').filter({ visible: true }).first()).toBeVisible()
})

test('desktop: deep links open a section or a plugin\'s settings inside the home screen', async ({ page }) => {
  await page.goto('/demo?enable=example&settings=plugins/example')
  await expect(page.getByTestId('plugin-settings-page')).toBeVisible()
  await expect(page.getByTestId('tab-board')).toBeVisible()
  await page.getByTestId('plugin-settings-back').click()
  await expect(page.getByTestId('plugin-row-example')).toBeVisible()
  // The phone's addresses (and the old /plugins/<id>) lead to the same place, without leaving the home screen.
  const go = (href: string) => page.evaluate((h) => { history.pushState(null, '', h); dispatchEvent(new PopStateEvent('popstate')) }, href)
  await page.keyboard.press('Escape')
  await go('/settings?section=about')
  await expect(page.getByTestId('settings-section-about')).toBeVisible()
  await expect(page.getByTestId('tab-board')).toBeVisible()
  await go('/plugins/example')
  await expect(page.getByTestId('plugin-settings-page')).toBeVisible()
})

test('desktop: the plugin list shows version, source and state; the menu has settings, reload and logs', async ({ page }) => {
  await page.goto('/demo?enable=example&settings=plugins')
  const row = page.getByTestId('plugin-row-example')
  await expect(row).toContainText('Example')
  await expect(row).toContainText('läuft')
  await expect(row).toContainText('gebündelt')
  await expect(row).toContainText(/v\d+\.\d+/)
  await page.getByTestId('plugin-more-example').click()
  await expect(page.getByText('Neu laden', { exact: true })).toBeVisible()
  await expect(page.getByText('Entfernen …')).toHaveCount(0) // bundled
  await page.getByText('Logs anzeigen', { exact: true }).click()
  await expect(page.getByTestId('plugin-logs-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('plugin-logs-dialog')).toBeHidden()
  await page.getByTestId('plugin-more-example').click()
  await page.getByText('Neu laden', { exact: true }).click()
  await expect(page.getByText('Neu geladen')).toBeVisible()
})

test('desktop: install from a ZIP, switched off until confirmed; update; remove', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/demo?settings=plugins')
  await page.getByTestId('plugin-install-open').click()
  const dialog = page.getByTestId('plugin-install-dialog')
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('plugin-install-check')).toBeDisabled()
  await pickZip(page)
  await page.getByTestId('plugin-install-check').click()
  // The confirmation: name, version, source, what it asks for, the warning.
  const confirm = page.getByTestId('plugin-install-confirm')
  await expect(confirm).toContainText('Lesezeichen')
  await expect(confirm).toContainText('v1.0.0')
  await expect(confirm).toContainText('bookmarks.zip')
  await expect(confirm).toContainText('storage')
  await expect(page.getByTestId('plugin-install-warning')).toContainText('Rechten des Backends')
  await page.getByTestId('plugin-install-ok').click()
  await expect(page.getByTestId('plugin-install-done')).toBeVisible()
  await page.getByTestId('plugin-install-finish').click()
  await expect(dialog).toBeHidden()
  // Installed, switched off, no tab yet.
  const row = page.getByTestId('plugin-row-bookmarks')
  await expect(row).toContainText('installiert')
  await expect(row).toContainText('aus')
  await expect(page.getByRole('tab', { name: 'Lesezeichen' })).toHaveCount(0)
  // Switching on asks for consent; then the tab is there.
  await page.getByTestId('plugin-toggle-bookmarks').click()
  await expect(page.getByTestId('plugin-confirm')).toContainText('Lesezeichen einschalten?')
  await page.getByTestId('plugin-confirm-ok').click()
  await expect(row).toContainText('läuft')
  await expect(page.getByRole('tab', { name: 'Lesezeichen' })).toBeVisible()

  // A second install is an update.
  await page.getByTestId('plugin-install-open').click()
  await pickZip(page)
  await page.getByTestId('plugin-install-check').click()
  await expect(page.getByTestId('plugin-install-update')).toContainText('1.0.0')
  await expect(page.getByTestId('plugin-install-ok')).toHaveText('Aktualisieren')
  await page.getByTestId('plugin-install-ok').click()
  await page.getByTestId('plugin-install-finish').click()
  await expect(row).toContainText('v1.1.0')

  // Remove: only installed plugins, after a confirmation.
  await page.getByTestId('plugin-gear-bookmarks').click()
  await page.getByTestId('plugin-remove').click()
  await expect(page.getByTestId('plugins-section')).toBeVisible()
  await expect(row).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Lesezeichen' })).toHaveCount(0)
})

test('desktop: install from a URL (GitHub), and the errors', async ({ page }) => {
  await page.goto('/demo?settings=plugins')
  await page.getByTestId('plugin-install-open').click()
  // A broken ZIP.
  await pickZip(page, { ...ZIP, name: 'broken.zip' })
  await page.getByTestId('plugin-install-check').click()
  await expect(page.getByTestId('plugin-install-error')).toContainText('corrupt ZIP')
  // Not a ZIP at all: refused in the app.
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('plugin-install-drop').click()
  await (await chooser).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  await expect(page.getByTestId('plugin-install-error')).toContainText('Keine ZIP-Datei')

  await page.getByTestId('plugin-install-way-url').click()
  const url = page.getByTestId('plugin-install-url')
  await url.fill('http://example.com/plugin.zip')
  await expect(page.getByText('Nur https-Adressen')).toBeVisible()
  await expect(page.getByTestId('plugin-install-check')).toBeDisabled()
  await url.fill('https://example.com/fail.zip')
  await page.getByTestId('plugin-install-check').click()
  await expect(page.getByTestId('plugin-install-error')).toContainText('download failed')
  await url.fill('https://github.com/example/bookmarks')
  await page.getByTestId('plugin-install-check').click()
  const confirm = page.getByTestId('plugin-install-confirm')
  await expect(confirm).toContainText('https://github.com/example/bookmarks')
  await expect(confirm).toContainText('api.github.com/repos/example/bookmarks/zipball')
  // Back to the form, then cancel: nothing installed.
  await page.getByTestId('plugin-install-back').click()
  await expect(url).toHaveValue('https://github.com/example/bookmarks')
  await page.getByTestId('plugin-install-back').click()
  await expect(page.getByTestId('plugin-install-dialog')).toBeHidden()
  await expect(page.getByTestId('plugin-row-bookmarks')).toHaveCount(0)
})

test('phone: the list of sections, a section per screen, a plugin\'s settings, back', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await page.goto('/demo?enable=example')
  await page.getByTestId('header-settings').tap()
  await expect(page.getByTestId('settings-sections')).toBeVisible()
  await page.getByTestId('settings-nav-plugins').tap()
  await expect(page.getByTestId('settings-screen-plugins')).toBeVisible()
  await expect(page.getByTestId('plugin-row-example')).toContainText('Example')
  await page.getByTestId('plugin-gear-example').tap()
  await expect(page.getByTestId('plugin-settings-screen')).toBeVisible()
  await expect(page.getByTestId('plugin-settings-form')).toBeVisible()
  const back = () => page.getByTestId('settings-back').locator('visible=true').tap()
  await back()
  await expect(page.getByTestId('settings-screen-plugins')).toBeVisible()
  await back()
  await expect(page.getByTestId('settings-sections')).toBeVisible()
  await back()
  await expect(page.getByTestId('settings-sections')).toBeHidden()
  // The install dialog, from a URL.
  await page.getByTestId('header-settings').tap()
  await page.getByTestId('settings-nav-plugins').tap()
  await page.getByTestId('plugin-install-open').tap()
  await page.getByTestId('plugin-install-way-url').tap()
  await page.getByTestId('plugin-install-url').fill('https://example.com/bookmarks.zip')
  await page.getByTestId('plugin-install-check').tap()
  await expect(page.getByTestId('plugin-install-confirm')).toContainText('Lesezeichen')
  await ctx.close()
})

// Before/after screenshots of the redesign (only with SHOTS_DIR).
for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: screenshots`, async ({ browser }, info) => {
    test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
    const dir = process.env.SHOTS_DIR
    const p = info.project.name
    // Desktop.
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme, baseURL: info.project.use.baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    const shot = async (pg: Page, name: string, form: string) => {
      if (form === 'desktop') await pg.mouse.move(0, 0)
      await pg.waitForTimeout(500)
      await pg.screenshot({ path: `${dir}/${name}-${form}-${scheme}-${p}.png` })
    }
    await page.goto('/demo?enable=example')
    await expect(page.getByTestId('tab-board')).toBeVisible()
    await shot(page, 'board', 'desktop')
    await page.getByTestId('header-settings').click()
    await expect(page.getByTestId('settings-section-overview')).toBeVisible()
    await shot(page, 'settings', 'desktop')
    await page.getByTestId('settings-nav-notifications').click()
    await shot(page, 'settings-notifications', 'desktop')
    await page.getByTestId('settings-nav-plugins').click()
    await expect(page.getByTestId('plugin-row-example')).toBeVisible()
    await shot(page, 'plugins', 'desktop')
    await page.getByTestId('plugin-more-example').click()
    await shot(page, 'plugins-menu', 'desktop')
    await page.keyboard.press('Escape')
    await page.getByTestId('plugin-gear-example').click()
    await expect(page.getByTestId('plugin-settings-page')).toBeVisible()
    await shot(page, 'plugin-settings', 'desktop')
    await page.keyboard.press('Escape')
    await page.getByTestId('plugin-install-open').click()
    await shot(page, 'install-zip', 'desktop')
    await pickZip(page)
    await shot(page, 'install-zip-picked', 'desktop')
    await page.getByTestId('plugin-install-way-url').click()
    await page.getByTestId('plugin-install-url').fill('https://github.com/example/bookmarks')
    await shot(page, 'install-url', 'desktop')
    await page.getByTestId('plugin-install-check').click()
    await expect(page.getByTestId('plugin-install-confirm')).toBeVisible()
    await shot(page, 'install-confirm', 'desktop')
    await ctx.close()

    // Phone.
    const ph = await phone(browser, info.project.use.baseURL, scheme)
    await ph.page.goto('/demo?enable=example')
    await expect(ph.page.getByTestId('header-settings')).toBeVisible()
    await shot(ph.page, 'board', 'phone')
    await ph.page.getByTestId('header-settings').tap()
    await expect(ph.page.getByTestId('settings-sections')).toBeVisible()
    await shot(ph.page, 'settings', 'phone')
    await ph.page.getByTestId('settings-nav-plugins').tap()
    await expect(ph.page.getByTestId('plugin-row-example')).toBeVisible()
    await shot(ph.page, 'plugins', 'phone')
    await ph.page.getByTestId('plugin-gear-example').tap()
    await expect(ph.page.getByTestId('plugin-settings-form')).toBeVisible()
    await shot(ph.page, 'plugin-settings', 'phone')
    await ph.page.getByTestId('settings-back').locator('visible=true').tap()
    await ph.page.getByTestId('plugin-install-open').locator('visible=true').tap()
    await ph.page.getByTestId('plugin-install-way-url').tap()
    await ph.page.getByTestId('plugin-install-url').fill('https://github.com/example/bookmarks')
    await shot(ph.page, 'install-url', 'phone')
    await ph.page.getByTestId('plugin-install-check').tap()
    await expect(ph.page.getByTestId('plugin-install-confirm')).toBeVisible()
    await shot(ph.page, 'install-confirm', 'phone')
    await ph.ctx.close()
  })
}

test('notifications share the daily limit with Ace and can release a held push', async ({ page }, info) => {
  await page.goto('/demo?bot=1&settings=notifications')
  await expect(page.getByTestId('push-daily')).toHaveValue('10')
  await expect(page.getByText('Nur als dringend markierte Nachrichten können Ruhezeiten umgehen.')).toBeVisible()
  if (process.env.SHOTS_DIR) {
    await page.getByTestId('push-send-demo').scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/push-desktop-${info.project.name}.png` })
  }
  await page.getByTestId('push-away').click()
  await expect(page.getByTestId('push-away')).toHaveAttribute('aria-checked', 'false')
  await page.getByTestId('push-limit').click()
  await expect(page.getByTestId('push-daily')).toHaveCount(0)
  await expect(page.getByText('Termin läuft')).toBeVisible()
  await page.getByTestId('push-send-demo').click()
  await expect(page.getByTestId('push-send-demo')).toHaveCount(0)
})

test('notifications share the same controls on an English phone', async ({ browser, baseURL }, info) => {
  const page = await browser.newPage({ baseURL, locale: 'en-US', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 }, colorScheme: 'dark' })
  await page.goto('/demo?bot=1&settings=notifications')
  await page.getByTestId('push-send-demo').scrollIntoViewIfNeeded()
  await expect(page.getByText('Only messages marked urgent can override quiet hours.')).toBeVisible()
  await expect(page.getByText('Hold during meetings')).toBeVisible()
  await expect(page.getByText('In a meeting')).toBeVisible()
  await expect(page.getByText('Send now', { exact: true })).toBeVisible()
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/push-phone-${info.project.name}.png` })
  await page.close()
})
