// Settings → Team → Connected boxes (components/settings/boxes) in the demo: inviting, taking a link, comparing the
// code, what Ace may answer himself, and disconnecting. States and links to paste: src/lib/demo-boxes.ts.
import { devices, expect, test, type Page } from '@playwright/test'
import { writeBoxLink } from '../../shared/peer'

const open = async (page: Page, state: string, more = '') => {
  await page.goto(`/demo?backend=1.0.0&team=1&settings=boxes&boxes=${state}${more}`)
  return page.getByTestId('settings-section-boxes')
}
const link = (code: string) => writeBoxLink('https://agentbox.example/app', { endpointId: 'b2'.repeat(32), code, key: 'c3'.repeat(32), relay: null })
const paste = async (page: Page, code: string) => {
  await page.getByTestId('box-paste-open').click()
  await page.getByTestId('box-paste').fill(link(code))
  await page.getByTestId('box-paste-look').click()
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('switched off, the settings do not name it', async ({ page }) => {
  await page.goto('/demo?backend=1.0.0&team=1&settings=members')
  await expect(page.getByTestId('settings-nav-members')).toBeVisible()
  await expect(page.getByTestId('settings-nav-boxes')).toHaveCount(0)
})

test('inviting: the link as a code, shown again, withdrawn and brought back', async ({ page }) => {
  await open(page, 'empty')
  await expect(page.getByTestId('boxes-empty')).toBeVisible()
  await page.getByTestId('box-connect').click()
  await expect(page.getByTestId('box-invite-qr')).toBeVisible()
  await expect(page.getByTestId('box-invite-link')).toContainText('#box=')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('box-invite')).toHaveCount(0)
  const list = page.getByTestId('boxes')
  await expect(list).toContainText('Offene Einladung')
  await button(page, 'Anzeigen').click()
  await page.getByTestId('box-invite-withdraw').click()
  await expect(page.getByTestId('boxes-empty')).toBeVisible()
  await page.getByTestId('toast-action').click()
  await expect(list).toContainText('Offene Einladung')
})

test('the inviting side compares the code and connects', async ({ page }) => {
  await open(page, 'confirm')
  await expect(page.getByTestId('boxes')).toContainText('Anna hat angenommen')
  await button(page, 'Bestätigen').click()
  await expect(page.getByTestId('box-code-digits')).toHaveText('482 913')
  await page.getByTestId('relation-own').click()
  await page.getByTestId('box-confirm').click()
  await expect(page.getByText('Mit CFO box verbunden')).toBeVisible()
  await expect(page.getByTestId('box-code')).toHaveCount(0)
  await expect(page.getByTestId('boxes')).toContainText('Anna · Meine Box')
})

test('the wrong box leaves nothing behind', async ({ page }) => {
  await open(page, 'confirm')
  await button(page, 'Bestätigen').click()
  await page.getByTestId('box-reject').click()
  await expect(page.getByTestId('boxes-empty')).toBeVisible()
})

test('taking a link: who it is from, then the code until the other side confirms', async ({ page }) => {
  await open(page, 'empty')
  await paste(page, 'cfo')
  await expect(page.getByTestId('box-accept')).toContainText('Anna möchte eine Box verbinden')
  await page.getByTestId('box-accept-connect').click()
  await expect(page.getByTestId('box-code-digits')).toHaveText('482 913')
  await expect(page.getByTestId('box-confirm')).toHaveCount(0)
  await expect(page.getByText('Mit CFO box verbunden')).toBeVisible({ timeout: 12_000 })
  await expect(page.getByTestId('boxes')).toContainText('Anna · Mein Team')
})

test('declining a link connects nothing', async ({ page }) => {
  await open(page, 'empty')
  await paste(page, 'cfo')
  await page.getByTestId('box-decline').click()
  await expect(page.getByTestId('boxes-empty')).toBeVisible()
})

test('a link that does not work says why and what to do', async ({ page }) => {
  await open(page, 'empty')
  const says: Record<string, string> = {
    expired: 'abgelaufen', used: 'schon benutzt', revoked: 'zurückgezogen', own: 'deiner eigenen Box', connected: 'schon verbunden',
    offline: 'nicht erreichbar', outdated: 'andere Box braucht ein Update', update: 'Deine Box braucht ein Update', full: 'Mehr als 50', nonsense: 'gibt es nicht',
  }
  await page.getByTestId('box-paste-open').click()
  for (const [code, text] of Object.entries(says)) {
    await page.getByTestId('box-paste').fill(link(code))
    await page.getByTestId('box-paste-look').click()
    await expect(page.getByTestId('box-accept-problem')).toContainText(text)
  }
})

test('releasing a fact, taking it back and undoing that', async ({ page }) => {
  await open(page, 'connected')
  await page.getByTestId('box-demo-box').click()
  await expect(page).toHaveURL(/#settings\/boxes\/demo-box$/)
  await expect(page.getByTestId('fact-release')).toBeDisabled()
  await page.getByTestId('fact-text').fill('Kostenstelle für IT Dienste: 4210')
  await page.getByTestId('fact-text').press('Enter')
  const released = page.getByTestId('box-released')
  await expect(released).toContainText('4210')
  await expect(page.getByTestId('fact-text')).toHaveValue('')
  await button(page, 'Zurücknehmen: Kostenstelle für IT Dienste: 4210').click()
  await expect(released).toContainText('Noch nichts')
  await page.getByTestId('toast-action').last().click()
  await expect(released).toContainText('4210')
})

test('while Ace only suggests, the page does not promise that he answers alone', async ({ page }) => {
  await open(page, 'connected', '&self=0')
  await page.getByTestId('box-demo-box').click()
  await expect(page.getByTestId('box-released')).toContainText('Was Ace für Vorschläge nutzt')
  await page.getByTestId('fact-text').fill('Kostenstelle für IT Dienste: 4210')
  await page.getByTestId('fact-text').press('Enter')
  await expect(page.getByText('Freigegeben. Ace nutzt das für seine Vorschläge.')).toBeVisible()
  await expect(page.getByText('selbst beantworten')).toHaveCount(0)
})

test('its name here, whose it is and who is in charge', async ({ page }) => {
  await open(page, 'connected')
  await page.getByTestId('box-demo-box').click()
  await page.getByTestId('box-label').fill('Buchhaltung')
  await page.getByTestId('box-label').press('Enter')
  await expect(page.getByTestId('box-head')).toContainText('Buchhaltung')
  await page.getByTestId('relation-own').click()
  await expect(page.getByTestId('relation-own')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('box-contact')).toContainText('Dich')
  await page.getByTestId('box-contact').click()
  await page.getByRole('menuitem', { name: 'Jonas' }).click()
  await expect(page.getByTestId('box-contact')).not.toContainText('Dich')
})

test('disconnecting asks first and leaves the connection to look at', async ({ page }) => {
  await open(page, 'connected')
  await page.getByTestId('box-demo-box').click()
  // The released facts load above the disconnect button and move it down.
  await expect(page.getByTestId('box-released')).toBeVisible()
  await page.getByTestId('box-end').click()
  await expect(page.getByTestId('box-end-dialog')).toContainText('Von CFO box trennen?')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('box-ended')).toHaveCount(0)
  await page.getByTestId('box-end').click()
  await page.getByTestId('box-end-confirm').click()
  await expect(page.getByTestId('box-ended')).toBeVisible()
  await expect(page.getByTestId('box-released')).toHaveCount(0)
  await page.getByTestId('team-back').click()
  await expect(page.getByTestId('box-demo-box')).toContainText('Getrennt')
})

test('a member sees the boxes and changes nothing, a viewer sees none', async ({ page }) => {
  await open(page, 'connected', '&as=member')
  await expect(page.getByTestId('box-demo-box')).toContainText('Anna')
  await expect(page.getByTestId('box-connect')).toHaveCount(0)
  await expect(page.getByTestId('box-demo-box')).toHaveAttribute('aria-disabled', 'true')
  await open(page, 'connected', '&as=viewer')
  await expect(page.getByTestId('no-access')).toBeVisible()
  await expect(page.getByTestId('settings-nav-boxes')).toHaveCount(0)
})

test('the other box is off', async ({ page }) => {
  await open(page, 'offline')
  await expect(page.getByTestId('box-demo-box')).toContainText('Gerade nicht erreichbar')
})

test.describe('phone', () => {
  const { defaultBrowserType: _, ...pixel } = devices['Pixel 7']
  test.use(pixel)
  test('from the list of settings to a released fact, with targets of 44 px', async ({ page }) => {
    await page.goto('/demo?backend=1.0.0&team=1&settings=boxes&boxes=connected')
    await page.getByTestId('box-demo-box').click()
    await page.getByTestId('fact-text').fill('Kostenstelle ist 4210')
    await page.getByTestId('fact-release').click()
    await expect(page.getByTestId('box-released')).toContainText('4210')
    await page.getByTestId('box-end').click()
    for (const id of ['box-end-confirm', 'fact-release', 'relation-own', 'box-contact']) {
      expect((await page.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44)
    }
  })
})

test('opening a link asks right away, from anywhere, and the address keeps nothing of it', async ({ page }) => {
  for (const settings of ['', '&settings=boxes']) {
    await page.goto(`/demo?backend=1.0.0&team=1&boxes=empty${settings}`)
    await expect(page.getByTestId('tab-chat')).toBeVisible()
    for (const time of ['first', 'again']) {
      await page.evaluate((hash) => { location.hash = hash }, link('cfo').split('#')[1])
      await expect(page.getByTestId('box-offer'), time).toContainText('CFO box')
      expect(page.url()).not.toContain('key=')
      await page.getByTestId('box-decline').click()
      await expect(page.getByTestId('box-accept')).toHaveCount(0)
    }
  }
})

test('signed out, a link asks to sign in first', async ({ page }) => {
  await page.goto(`/${link('cfo').slice(link('cfo').indexOf('#'))}`)
  await expect(page.getByText('Melde dich zuerst bei deiner Agentbox an')).toBeVisible()
  await page.waitForTimeout(500) // Expo Router writes the address once more after the start
  expect(page.url()).not.toContain('key=')
})
