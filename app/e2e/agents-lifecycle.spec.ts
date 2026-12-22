// Settings → Agents, profile lifecycle and SOUL (ADR 0042) against the demo backend (lib/demo-agents.ts): a row's
// "…" menu describes, renames, deletes (confirm names what goes and says a backup is exported first) or opens the
// SOUL editor; the served profile and Ace's offer neither rename nor delete, Ace's SOUL is read-only; "Neues Profil"
// creates one; every write shows with an undo, a SOUL save also with its diff; a deleted profile's backup can be
// restored. With SHOTS_DIR set, the last test writes $SHOTS_DIR/lifecycle-<view>-<form>-<scheme>-<engine>.png.
import { expect, test, type Browser, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-01T10:00:00+01:00')
const row = (page: Page, name: string) => page.getByTestId(`agent-row-${name}`)
const more = (page: Page, name: string) => page.getByTestId(`agent-more-${name}`).locator('visible=true')
const change = (page: Page) => page.getByTestId('agents-change')

async function openAgents(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?bot=1')
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-agents').click()
  await expect(page.getByTestId('agent-model-default').locator('visible=true')).toHaveText('claude-opus-5-6')
}
async function menu(page: Page, name: string, item: string) {
  await more(page, name).click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('the served profile and Ace\'s cannot be renamed or deleted; Ace\'s SOUL is read-only', async ({ page }) => {
  await openAgents(page)
  await more(page, 'default').click()
  await expect(page.getByRole('menuitem', { name: 'SOUL bearbeiten' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Umbenennen' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Löschen …' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await menu(page, 'default-ace', 'SOUL ansehen')
  const soul = page.getByTestId('agent-soul-default-ace')
  await expect(soul.getByTestId('agent-soul-input')).toHaveValue(/Du bist Ace/)
  await expect(soul.getByTestId('agent-soul-input')).not.toBeEditable()
  await expect(soul).toContainText('Nur lesen')
  await expect(soul.getByTestId('agent-soul-save')).toHaveCount(0)
})

test('SOUL: edit, save, see the diff, undo', async ({ page }) => {
  await openAgents(page)
  await menu(page, 'support', 'SOUL bearbeiten')
  const input = page.getByTestId('agent-soul-support').getByTestId('agent-soul-input')
  await expect(input).toHaveValue(/Du beantwortest Support-Tickets/)
  await expect(page.getByTestId('agent-soul-save')).toBeDisabled()
  await input.fill('# Support\n\nDu beantwortest Support-Tickets.\nSei freundlich und genau.\nAntworte auf Deutsch.\n')
  await page.getByTestId('agent-soul-save').click()
  await expect(change(page)).toContainText('SOUL von support gespeichert')
  await page.getByTestId('agents-diff-toggle').click()
  const diff = page.getByTestId('agent-soul-diff')
  await expect(diff).toContainText('+ Antworte auf Deutsch.')
  await expect(diff).toContainText('- Entwirf Antworten; schick sie nie selbst ab.')
  await page.getByTestId('agents-undo').click()
  await expect(change(page)).toHaveCount(0)
  await menu(page, 'support', 'SOUL bearbeiten')
  await expect(page.getByTestId('agent-soul-support').getByTestId('agent-soul-input')).toHaveValue(/Entwirf Antworten/)
})

test('create a profile with a model, rename it, change its description, undo the rename', async ({ page }) => {
  await openAgents(page)
  await page.getByTestId('agents-new-open').click()
  await page.getByTestId('agents-new-name').fill('Support')
  await expect(page.getByTestId('agents-new-name')).toHaveValue('support')
  await expect(page.getByTestId('agents-new-form')).toContainText('gibt es schon')
  await expect(page.getByTestId('agents-new-create')).toBeDisabled()
  await page.getByTestId('agents-new-name').fill('writer')
  await page.getByTestId('agents-new-description').fill('Schreibt Blogposts')
  await page.getByTestId('agents-new-model').locator('visible=true').click()
  await page.getByRole('menuitem', { name: 'claude-sonnet-5-5' }).click()
  await page.getByTestId('agents-new-create').click()
  await expect(change(page)).toContainText('Profil writer angelegt')
  await expect(row(page, 'writer')).toContainText('Schreibt Blogposts')
  await expect(page.getByTestId('agent-model-writer').locator('visible=true')).toHaveText('claude-sonnet-5-5')

  await menu(page, 'writer', 'Umbenennen')
  await page.getByTestId('agent-rename-input').fill('author')
  await page.getByTestId('agent-rename-save').click()
  await expect(change(page)).toContainText('writer heißt jetzt author')
  await expect(row(page, 'author')).toBeVisible()
  await expect(row(page, 'writer')).toHaveCount(0)
  await page.getByTestId('agents-undo').click()
  await expect(row(page, 'writer')).toBeVisible()

  await menu(page, 'writer', 'Beschreibung ändern')
  await page.getByTestId('agent-describe-input').fill('Schreibt Blogposts und Newsletter')
  await page.getByTestId('agent-describe-save').click()
  await expect(row(page, 'writer')).toContainText('und Newsletter')
})

test('delete: the confirmation names what goes; backup, undo and restore', async ({ page }) => {
  await openAgents(page)
  await menu(page, 'support', 'Löschen …')
  const confirm = page.getByTestId('agent-delete-support')
  await expect(confirm.getByTestId('agent-delete-contents')).toContainText('51 Sitzungen, 2 Gedächtnisdateien, 4 Skills, 1 Cron-Job')
  await expect(confirm).toContainText('Diese Labels verlieren ihren Bot: Support')
  await expect(confirm).toContainText('Zugangsdaten (.env, Logins) sind darin nicht enthalten')
  await page.getByTestId('agent-delete-confirm').click()
  await expect(row(page, 'support')).toHaveCount(0)
  await expect(change(page)).toContainText('support gelöscht · Backup support-')
  // The undo imports the backup again.
  await page.getByTestId('agents-undo').click()
  await expect(row(page, 'support')).toBeVisible()
  // Delete again, then restore from the backups list.
  await menu(page, 'support', 'Löschen …')
  await page.getByTestId('agent-delete-confirm').click()
  await expect(row(page, 'support')).toHaveCount(0)
  await expect(page.getByTestId('agents-backups')).toBeVisible()
  await page.getByTestId('agents-restore-support').first().click()
  await expect(row(page, 'support')).toBeVisible()
  await expect(change(page)).toContainText('support aus dem Backup wiederhergestellt')
  await expect(page.getByTestId('agents-restore-support').first()).toHaveText('Name belegt')
})

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}
async function phoneAgents(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?bot=1')
  await page.getByTestId('header-settings').tap()
  await page.getByTestId('settings-nav-agents').tap()
  await expect(page.getByTestId('agent-model-default').locator('visible=true')).toHaveText('claude-opus-5-6')
}

test('phone: the row actions in a bottom sheet, the SOUL editor inline', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await phoneAgents(page)
  await more(page, 'data').tap()
  await expect(page.getByTestId('agent-action-delete').locator('visible=true')).toBeVisible()
  await page.getByTestId('agent-action-soul').locator('visible=true').tap()
  const input = page.getByTestId('agent-soul-data').getByTestId('agent-soul-input')
  await expect(input).toBeVisible()
  const box = await input.boundingBox()
  expect(box!.width).toBeGreaterThan(390 - 2 * 16 - 40)
  await ctx.close()
})

// ---------- screenshots (SHOTS_DIR) ----------
test('screenshots: desktop and phone, light and dark', async ({ browser }, info) => {
  test.skip(!process.env.SHOTS_DIR, 'set SHOTS_DIR to write screenshots')
  test.setTimeout(180_000)
  const dir = process.env.SHOTS_DIR
  const p = info.project.name
  const settle = async (page: Page) => { await page.mouse.move(0, 0).catch(() => {}); await page.waitForTimeout(400) }
  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, colorScheme: scheme, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    await openAgents(page)
    await menu(page, 'support', 'SOUL bearbeiten')
    const input = page.getByTestId('agent-soul-support').getByTestId('agent-soul-input')
    await expect(input).toHaveValue(/Support-Tickets/)
    await input.fill('# Support\n\nDu beantwortest Support-Tickets.\nSei freundlich und genau.\nAntworte auf Deutsch.\n')
    await page.getByTestId('agent-soul-save').click()
    await page.getByTestId('agents-diff-toggle').click()
    await settle(page)
    await page.screenshot({ path: `${dir}/lifecycle-soul-desktop-${scheme}-${p}.png` })
    await menu(page, 'data', 'Löschen …')
    await expect(page.getByTestId('agent-delete-contents')).toBeVisible()
    await page.getByTestId('agent-delete-data').scrollIntoViewIfNeeded()
    await settle(page)
    await page.screenshot({ path: `${dir}/lifecycle-delete-desktop-${scheme}-${p}.png` })
    await page.getByTestId('agents-new-open').click()
    await page.getByTestId('agents-new-name').fill('writer')
    await page.getByTestId('agents-new-description').fill('Schreibt Blogposts')
    await page.getByTestId('agents-new-form').scrollIntoViewIfNeeded()
    await settle(page)
    await page.screenshot({ path: `${dir}/lifecycle-new-desktop-${scheme}-${p}.png` })
    await ctx.close()

    const ph = await phone(browser, info.project.use.baseURL, scheme)
    await phoneAgents(ph.page)
    await more(ph.page, 'support').tap()
    await settle(ph.page)
    await ph.page.screenshot({ path: `${dir}/lifecycle-menu-phone-${scheme}-${p}.png` })
    await ph.page.getByTestId('agent-action-delete').locator('visible=true').tap()
    await expect(ph.page.getByTestId('agent-delete-contents')).toBeVisible()
    await ph.page.getByTestId('agent-delete-support').scrollIntoViewIfNeeded()
    await settle(ph.page)
    await ph.page.screenshot({ path: `${dir}/lifecycle-delete-phone-${scheme}-${p}.png` })
    await ph.ctx.close()
  }
})
