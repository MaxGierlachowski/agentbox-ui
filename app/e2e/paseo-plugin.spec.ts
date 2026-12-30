// The bundled Paseo plugin in demo mode (server/plugins/paseo/, its demo.mjs): off by default, like on a
// backend. Off, nothing names Paseo outside Settings → Plugins: the cards carry only Hermes' own subagents,
// the inbox has no "Agents" filter and no agent permission, there is no agent push switch and no Paseo
// library target. Switched on (consent dialog with its host.* capabilities) its agents, their pane and the
// inbox permission appear live, and its settings page shows its settings and the state of its building blocks.
import { expect, test, type Browser, type Page } from '@playwright/test'

const SITE = 'Landingpage-Build reparieren und deployen'

async function phone(browser: Browser, baseURL: string | undefined) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}
const visible = (page: Page, testID: string) => page.getByTestId(testID).filter({ visible: true })
const noPaseo = (page: Page) => expect(page.locator('body')).not.toContainText('Paseo')

test('desktop: off by default, nothing names Paseo; only Hermes\' own subagents on the cards', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo')
  await expect(page.getByText(SITE).filter({ visible: true }).first()).toBeVisible()
  await expect(visible(page, 'agent-chip-hermes')).toHaveCount(2)
  await expect(page.getByTestId('agent-chip-paseo')).toHaveCount(0)
  await noPaseo(page)

  // Inbox: no "Agents" filter, no agent permission or event.
  await page.getByTestId('tab-inbox').click()
  await expect(page.getByText('Alle Quellen').filter({ visible: true })).toBeVisible()
  await expect(page.getByText('Agents', { exact: true }).filter({ visible: true })).toHaveCount(0)
  await expect(page.getByText(/Freigabe$/).filter({ visible: true })).toHaveCount(0)
  await noPaseo(page)

  // Skills & MCPs: no target of the plugin.
  await page.getByTestId('tab-library').click()
  await expect(visible(page, 'library-card').first()).toBeVisible()
  await expect(page.getByText('Claude (Research)')).toHaveCount(0)
  await noPaseo(page)

  // Notifications: no switch for agent events.
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByTestId('settings-nav-notifications').click()
  await expect(page.getByTestId('settings-section-notifications')).toBeVisible()
  await expect(page.getByTestId('setting-push-agents')).toHaveCount(0)
  await noPaseo(page)

  // Settings → Plugins lists it, switched off; a tab-less plugin adds no tab.
  await page.getByTestId('settings-nav-plugins').click()
  await expect(page.getByTestId('plugin-row-paseo')).toContainText('Paseo')
  await expect(page.getByTestId('plugin-state-paseo')).toContainText('aus')
  expect(errors).toEqual([])
})

test('desktop: switched on (consent with host capabilities), agents, pane and permission appear live; off again, gone', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo?settings=plugins')
  await page.getByTestId('plugin-toggle-paseo').click()
  const dialog = page.getByTestId('plugin-confirm')
  await expect(dialog).toContainText('Paseo einschalten?')
  await expect(dialog).toContainText('deine Coding Agents an den Chats zeigen')
  await expect(dialog).toContainText('erkennen, wenn ein Konto sein Limit erreicht hat')
  await expect(dialog).toContainText('die Konten deiner Coding Agents in Skills & MCPs zeigen')
  await expect(dialog).toContainText('Ace und deine Profile so einrichten')
  // What switching it on changes beyond the capabilities (the manifest's consentNote).
  await expect(page.getByTestId('plugin-confirm-note')).toHaveCount(0)
  await page.getByTestId('plugin-confirm-details').click()
  await expect(page.getByTestId('plugin-confirm-note')).toBeVisible()
  await page.getByTestId('plugin-confirm-ok').click()
  await expect(page.getByTestId('plugin-state-paseo')).toContainText('läuft')

  // Its settings page: its status, the building blocks (one with a fix), its settings from the manifest.
  await page.getByTestId('plugin-gear-paseo').click()
  await expect(page.getByTestId('plugin-settings-page')).toBeVisible()
  await expect(page.getByTestId('plugin-state-ok')).toContainText('Verbunden')
  await expect(page.getByTestId('plugin-checks')).toContainText('Verbindung zu Paseo')
  await expect(page.getByTestId('plugin-settings-page')).not.toContainText(/daemon:|paseo-mcp|mcp_servers/)
  await page.getByTestId('plugin-check-profile:work:skill-action').click()
  await expect(page.getByTestId('plugin-check-profile:work:skill-action')).toHaveCount(0, { timeout: 10_000 })
  await expect(page.getByTestId('plugin-check-profile:work:skill')).toContainText('Eingerichtet (Demo)')
  await expect(page.getByTestId('plugin-settings-form')).toHaveCount(0)
  await page.getByTestId('plugin-details').click()
  await expect(page.getByTestId('plugin-settings-page')).toContainText('mcp_servers.paseo')
  await expect(page.getByTestId('plugin-settings-form')).toContainText('Daemon URL')

  // The board: its agents on the card, next to Hermes' own subagents.
  await page.getByTestId('tab-board').click()
  await expect(visible(page, 'agent-chip-paseo')).toHaveCount(3)
  await expect(visible(page, 'agent-chip-hermes')).toHaveCount(2)
  await page.getByText(SITE).filter({ visible: true }).first().click()
  await page.getByRole('button', { name: 'Agents' }).first().click()
  await expect(page.getByText('Lighthouse check').filter({ visible: true }).last()).toBeVisible()
  await expect(page.getByText(/^Paseo · /).filter({ visible: true }).first()).toBeVisible()
  await page.getByText('Fix Astro build').filter({ visible: true }).last().click()
  await expect(page.getByText('Der Adapter ist installiert, der Build läuft wieder.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'In Paseo öffnen' })).toBeVisible()
  await page.keyboard.press('Escape')

  // The inbox: the permission, labelled by its source, and the "Agents" filter.
  await page.getByTestId('tab-inbox').click()
  await expect(page.getByText('Paseo-Freigabe').filter({ visible: true })).toBeVisible()
  await expect(page.getByText('Agents', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText('Agent fertig').filter({ visible: true }).first()).toBeVisible()

  // Notifications: the switch, named after the source.
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByTestId('settings-nav-notifications').click()
  await expect(page.getByTestId('setting-push-agents')).toContainText('Agent-Ereignisse einbeziehen (Paseo)')

  // Off again: gone from the board and the inbox, live.
  await page.getByTestId('settings-nav-plugins').click()
  await page.getByTestId('plugin-toggle-paseo').click()
  await expect(page.getByTestId('plugin-state-paseo')).toContainText('aus')
  await page.getByTestId('tab-board').click()
  await expect(page.getByTestId('agent-chip-paseo')).toHaveCount(0)
  await expect(visible(page, 'agent-chip-hermes')).toHaveCount(2)
  await page.getByTestId('tab-inbox').click()
  await expect(page.getByText('Paseo-Freigabe')).toHaveCount(0)
  await noPaseo(page)
  expect(errors).toEqual([])
})

test('desktop: ?paseo=on starts with it on; ?plugins=off&paseo=on has it as the only plugin', async ({ page }) => {
  await page.goto('/demo?plugins=off&paseo=on&tab=library')
  await expect(page.getByTestId('filter-target-claude:research')).toBeVisible()
  await page.getByTestId('tab-board').click()
  await expect(visible(page, 'agent-chip-paseo')).toHaveCount(3)
  // No plugin tab in the header: Paseo has none.
  await expect(page.locator('[role=tab][data-testid^="tab-plugin:"]')).toHaveCount(0)
})

test('phone: off by default; on (?paseo=on), its agents and pane, no plugin row for a tab-less plugin, its settings page', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  const errors = watchErrors(page)
  await page.goto('/demo?plugins=off&paseo=off')
  await expect(page.getByText(SITE).filter({ visible: true }).first()).toBeVisible()
  await expect(visible(page, 'agent-chip-hermes')).toHaveCount(2)
  await noPaseo(page)
  await page.getByTestId('tab-inbox').tap()
  await expect(page.getByText('Alle Quellen').filter({ visible: true })).toBeVisible()
  await expect(page.getByText('Agents', { exact: true }).filter({ visible: true })).toHaveCount(0)
  await ctx.close()

  const ph = await phone(browser, info.project.use.baseURL)
  const p = ph.page
  const errs = watchErrors(p)
  await p.goto('/demo?plugins=off&paseo=on')
  await expect(visible(p, 'agent-chip-paseo').first()).toBeVisible()
  const tabs = await p.locator('[role=tab][data-testid^="tab-"]').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getAttribute('data-testid')))
  // A plugin without tabs adds none: the bar is the four home tabs and More (ADR 0044), whose sheet has no plugin row.
  expect(tabs).toEqual(['tab-board', 'tab-chat', 'tab-inbox', 'tab-library', 'tab-more'])
  await p.getByTestId('tab-more').tap()
  await expect(p.getByTestId('more-sheet-artifacts')).toBeVisible()
  await expect(p.locator('[data-testid^="more-sheet-plugin:"]')).toHaveCount(0)
  await p.getByTestId('more-sheet-scrim').tap({ position: { x: 195, y: 100 } })
  await p.getByText(SITE).filter({ visible: true }).first().tap()
  await p.getByRole('button', { name: 'Agents' }).filter({ visible: true }).first().tap()
  // The chat names the agent as well: wait for the pane, else the back button of the chat behind it is taken.
  await expect(visible(p, 'agents-mode-tree')).toBeVisible()
  await expect(p.getByText('Fix Astro build').filter({ visible: true }).first()).toBeVisible()
  await p.getByRole('button', { name: 'Zurück' }).filter({ visible: true }).last().tap()
  // The pane's back navigation must be done before the next page load.
  await expect(p).toHaveURL(/\/thread\/demo-site$/)
  // Its settings page on the phone: the building blocks and the settings from the manifest.
  await p.goto('/demo?plugins=off&paseo=on&settings=plugins/paseo')
  await expect(visible(p, 'plugin-checks')).toContainText('Mehrere Claude Konten')
  await visible(p, 'plugin-details').tap()
  await expect(visible(p, 'plugin-settings-form')).toContainText('Daemon URL')
  expect([...errors, ...errs]).toEqual([])
  await ph.ctx.close()
})
