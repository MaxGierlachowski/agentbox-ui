// Ace's questions to hidden helpers (ADR 0043) against the demo backend: the log in Settings → Ace (whom he asked,
// the question, how it ended; a tap shows the answer, what he did then, tokens), the limits, his default project,
// and a helper's approval in the inbox (/demo?bot=helper), which has no chat to open.
// With SHOTS_DIR set, the last tests write $SHOTS_DIR/<project>/<scheme>-<form>-<view>.png (light and dark).
import { expect, test, type Page } from '@playwright/test'

const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const
const forms = Object.keys(FORMS) as (keyof typeof FORMS)[]
const bot = (page: Page) => page.getByTestId('settings-section-bot')

/** A project in the picker: a menu on the desktop, a sheet on a phone. */
const pick = (page: Page, form: keyof typeof FORMS, id: string, name: string) => (form === 'phone' ? page.getByTestId(`bot-project-${id}`) : page.getByText(name, { exact: true }).last()).click()

async function open(page: Page, query: string) {
  await page.goto(`/demo?places=1&${query}`)
  const ready = query.includes('settings=') ? bot(page) : page.getByText('Freigabe nötig')
  await expect(ready.filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 })
}

for (const form of forms) test.describe(form, () => {
  test.use(FORMS[form])
  test('the log shows his questions, a tap the answer', async ({ page }) => {
    await open(page, 'bot=1&settings=bot')
    const row = bot(page).getByTestId('bot-consult-demo-c1')
    await row.scrollIntoViewIfNeeded()
    await expect(row).toContainText('Frage an Support-Bot')
    await expect(row).toContainText('Ist die Rechnung 2026-118 bezahlt')
    await expect(row).toContainText('Beantwortet')
    await expect(row).toContainText('42 s')
    await expect(bot(page).getByTestId('bot-consult-detail-demo-c1')).toHaveCount(0)
    await bot(page).getByTestId('bot-consult-open-demo-c1').click()
    const detail = bot(page).getByTestId('bot-consult-detail-demo-c1')
    await expect(detail).toContainText('Nicht bezahlt.')
    await expect(detail).toContainText('Was Ace daraufhin tat')
    await expect(detail).toContainText('Entwurf angelegt · Zweite Erinnerung zu Rechnung 2026-118')
    await expect(detail).toContainText('8.420 Token rein, 312 raus')
    await bot(page).getByTestId('bot-consult-open-demo-c1').click()
    await expect(detail).toHaveCount(0)
    // Refused and timed out say why.
    await expect(bot(page).getByTestId('bot-consult-demo-c2')).toContainText('Zeit abgelaufen')
    await expect(bot(page).getByTestId('bot-consult-demo-c2')).toContainText('Projekt Carrot Tracker')
    await bot(page).getByTestId('bot-consult-open-demo-c3').click()
    await expect(bot(page).getByTestId('bot-consult-detail-demo-c3')).toContainText('Nur-Lesen ist in ops nicht eingerichtet')
    // Nothing scrolls sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })

  test('limits and the default project can be changed', async ({ page }) => {
    await open(page, 'bot=1&settings=bot')
    const perDay = bot(page).getByTestId('bot-consult-per-day')
    await expect(perDay).toHaveValue('10')
    await perDay.fill('4')
    await perDay.press('Enter')
    await bot(page).getByTestId('bot-consult-timeout').fill('20')
    await bot(page).getByTestId('bot-consult-timeout').press('Enter')
    await expect(perDay).toHaveValue('4')
    await expect(bot(page).getByTestId('bot-consult-parallel')).toHaveValue('2')
    const project = bot(page).getByTestId('bot-project')
    await expect(project).toHaveText('Standard')
    await project.click()
    await pick(page, form, 'demo-p-bunny', 'Bunny Zip')
    await expect(project).toHaveText('Bunny Zip')
    await expect(perDay).toHaveValue('4')
  })

  test('a chosen project that is gone is said, and choosing another one ends it', async ({ page }) => {
    await open(page, 'bot=helper&settings=bot')
    await expect(bot(page).getByTestId('bot-project-missing')).toContainText('gibt es nicht mehr')
    await expect(bot(page).getByTestId('bot-project')).toHaveText('Bitte wählen')
    await expect(bot(page).getByTestId('bot-consult-demo-c4')).toContainText('Wartet auf dich')
    await bot(page).getByTestId('bot-project').click()
    await pick(page, form, 'demo-p-carrot', 'Carrot Tracker')
    await expect(bot(page).getByTestId('bot-project-missing')).toHaveCount(0)
  })

  test('a helper\'s approval is answered in the inbox and opens no chat', async ({ page }) => {
    await open(page, 'bot=helper&tab=inbox')
    const title = page.getByText('Ace · Helfer (Support-Bot)').filter({ visible: true }).first()
    await expect(title).toBeVisible()
    await expect(page.getByText(/^Hat gefragt: Ist die Erstattung/).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('Immer erlauben').filter({ visible: true }).first()).toBeVisible() // the other chat's request
    const card = title.locator('xpath=ancestor::*[.//*[text()="Einmal erlauben"]][1]')
    await expect(card.getByText('Immer erlauben')).toHaveCount(0)
    await expect(card.getByRole('button', { name: 'Im Thread öffnen' })).toHaveCount(0)
    await card.getByText('Einmal erlauben').click()
    await expect(page.getByText('Ace · Helfer (Support-Bot)').filter({ visible: true })).toHaveCount(0)
  })

  test('an approval that ran out stays in the inbox; asking again leads to a new approval', async ({ page }) => {
    await open(page, 'bot=helper&tab=inbox')
    const row = page.getByTestId('inbox-lapsed-demo-lapsed').filter({ visible: true })
    await row.scrollIntoViewIfNeeded()
    await expect(row).toContainText('Ace · Helfer (Rechnungs-Bot)')
    await expect(row).toContainText('abgelaufen')
    await expect(row).toContainText('Hat gefragt: Ging die Erinnerung zu Rechnung 2026-121 raus?')
    await expect(row).toContainText('billing: send_reminder')
    await expect(row).toContainText('{"invoice":"2026-121"}')
    await expect(row).toContainText('Nicht ausgeführt.')
    await row.getByTestId('inbox-ask-again').click()
    await expect(row.getByTestId('inbox-ask-again')).toHaveCount(0)
    await expect(row).toContainText('Die Frage wurde noch einmal gestellt.')
    const fresh = page.getByTestId('inbox-open').filter({ visible: true })
    await expect(fresh).toContainText('Ein Helfer von Ace möchte send_reminder ausführen')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })

  for (const scheme of ['light', 'dark'] as const) test(`${scheme}: screenshots of the log, the limits, the project and the inbox`, async ({ page }, info) => {
    test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    const shot = async (view: string) => { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS_DIR}/${info.project.name}/${scheme}-${form}-${view}.png` }) }
    await open(page, 'bot=helper&settings=bot')
    await bot(page).getByTestId('bot-consult-open-demo-c1').click()
    for (const [view, id, block] of [['log', 'bot-consult-demo-c4', 'start'], ['limits', 'bot-consult-limits', 'center'], ['project', 'bot-project-row', 'center']] as const) {
      await bot(page).getByTestId(id).evaluate((el, b) => el.scrollIntoView({ block: b }), block)
      await shot(view)
    }
    await open(page, 'bot=helper&tab=inbox')
    await shot('inbox')
    await page.getByTestId('inbox-lapsed-demo-lapsed').filter({ visible: true }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('lapsed')
  })
})
