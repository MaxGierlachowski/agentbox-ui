// Settings, "What Ace works with" (components/settings/work), a test per function: AI accounts, keys and model (K1),
// code (K2), services and skills (K3) and the box's browser (K4), on the demo's box (lib/demo-box.ts).
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

declare const process: { env: Record<string, string | undefined> }
const open = async (page: Page, section: string, setup = '') => {
  await page.goto(`/demo?backend=${APP.version}&settings=${section}${setup}`)
  await expect(page.getByTestId(`settings-section-${section}`)).toBeVisible()
}
const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` }) } }
/** Answers the browser's dialogs with yes and keeps what they said. */
const dialogs = (page: Page) => { const said: string[] = []; page.on('dialog', (d) => { said.push(d.message()); d.accept() }); return said }
const pick = async (page: Page, picker: string, option: string) => { await page.getByTestId(picker).click(); await page.getByRole('menuitem', { name: option }).or(page.getByRole('menuitemradio', { name: option })).first().click() }

test.beforeEach(({ context }) => context.route('https://auth.example.com/**', (r) => r.fulfill({ body: 'sign in' })))

test.describe('K1, AI account', () => {
  async function addAccount(page: Page, name: string) {
    await page.getByTestId('account-add').click()
    await page.getByTestId('account-label').fill(name)
    const popup = page.waitForEvent('popup')
    await page.getByTestId('account-sign-in').click()
    await (await popup).close()
    await page.getByTestId('ai-code-input').fill('good-code')
    await page.getByTestId('ai-code-send').click()
    await expect(page.getByTestId('ai-accounts')).toContainText(name)
  }

  test('private connections: on, listed with their origin in Skills & MCPs, and gone when switched off', async ({ page }) => {
    await open(page, 'ai')
    const allow = page.getByTestId('private-connections-switch')
    await expect(allow).toBeChecked()
    await expect(page.getByTestId('ai-private-connections')).toContainText('Gilt für Agents, die danach starten.')
    await shot(page, 'settings-private-connections')
    const list = async () => { await page.getByTestId('tab-library').click(); await page.getByTestId('segment-mcps').click(); return page.getByTestId('private-connection') }
    const rows = await list()
    await expect(rows).toHaveCount(3)
    await expect(rows.first()).toContainText('Gmail')
    await expect(rows.first()).toContainText('aus deinem claude.ai Konto')
    await expect(rows.last()).toContainText('Anmeldung in claude.ai nötig')
    await page.getByTestId('library-search').fill('notion')
    await expect(rows).toHaveCount(1)
    await page.getByTestId('library-search').fill('')
    await page.getByTestId('header-settings').click()
    await page.getByTestId('settings-nav-ai').click()
    await allow.click()
    await expect(allow).not.toBeChecked()
    await list()
    await expect(rows).toHaveCount(0)
  })

  test('the owner lets the agents use one connection without asking, and takes it back', async ({ page }) => {
    await open(page, 'ai')
    await page.getByTestId('tab-library').click()
    await page.getByTestId('segment-mcps').click()
    const rows = page.getByTestId('private-connection')
    await expect(rows).toHaveCount(3)
    const note = page.getByTestId('private-trust-note')
    await expect(note).toContainText('auch wenn sie dort etwas ändern oder löschen')
    const switches = page.getByTestId('private-trust-switch')
    await expect(switches).toHaveCount(3)
    for (const s of await switches.all()) await expect(s).not.toBeChecked()
    const gmail = page.getByRole('switch', { name: 'Gmail ohne Rückfrage benutzen' })
    await gmail.click()
    await expect(gmail).toBeChecked()
    await expect(page.getByRole('switch', { name: 'Notion ohne Rückfrage benutzen' })).not.toBeChecked()
    await shot(page, 'library-private-connection-trusted')
    // Read again from the box, it stays.
    await page.reload()
    await page.getByTestId('tab-library').click()
    await page.getByTestId('segment-mcps').click()
    await expect(page.getByRole('switch', { name: 'Gmail ohne Rückfrage benutzen' })).toBeChecked()
    await page.getByRole('switch', { name: 'Gmail ohne Rückfrage benutzen' }).click()
    await expect(page.getByRole('switch', { name: 'Gmail ohne Rückfrage benutzen' })).not.toBeChecked()
  })

  test('no trust switch on a box from before it, nor for somebody who is not the owner', async ({ page }) => {
    for (const setup of ['&setup=notrust', '&team=1&as=admin']) {
      await open(page, 'ai', setup)
      await page.getByTestId('tab-library').click()
      await page.getByTestId('segment-mcps').click()
      await expect(page.getByTestId('private-connection')).toHaveCount(3)
      await expect(page.getByTestId('private-trust-switch')).toHaveCount(0)
      await expect(page.getByTestId('private-trust-note')).toHaveCount(0)
    }
  })

  test('add a second account, make it the default, disconnect it', async ({ page }) => {
    const said = dialogs(page)
    await open(page, 'ai')
    const accounts = page.getByTestId(/^account-(claude|account-\d+)$/)
    await expect(accounts).toHaveCount(1)
    await addAccount(page, 'Arbeit')
    await expect(accounts).toHaveCount(2)
    await expect(accounts.nth(0)).toContainText('Standard')
    await accounts.nth(1).getByRole('button', { name: 'Arbeit als Standard' }).click()
    await expect(accounts.nth(1)).toContainText('Standard')
    await expect(accounts.nth(0)).not.toContainText('· Standard')
    await shot(page, 'settings-ai-two-accounts')
    await accounts.nth(1).getByRole('button', { name: 'Arbeit trennen' }).click()
    await expect(accounts).toHaveCount(1)
    expect(said[0]).toContain('Arbeit trennen?')
  })

  test('a wrong code says so and adds nothing', async ({ page }) => {
    await open(page, 'ai')
    await page.getByTestId('account-add').click()
    await page.getByTestId('account-sign-in').click()
    await page.getByTestId('ai-code-input').fill('wrong-code')
    await page.getByTestId('ai-code-send').click()
    await expect(page.getByRole('alert')).toContainText('Der Code hat nicht funktioniert')
    await expect(page.getByTestId('account-sign-in')).toBeVisible()
  })

  test('a key per provider: refused, saved, replaced, removed', async ({ page }) => {
    const said = dialogs(page)
    await open(page, 'ai')
    for (const id of ['anthropic', 'openai', 'openrouter']) await expect(page.getByTestId(`key-${id}`)).toContainText('Nicht verbunden')
    await page.getByTestId('key-open-openai').click()
    await page.getByTestId('key-input-openai').fill('sk-invalid-key')
    await page.getByTestId('key-save-openai').click()
    await expect(page.getByRole('alert')).toContainText('abgelehnt')
    await page.getByTestId('key-input-openai').fill('sk-good-key-1234')
    await page.getByTestId('key-save-openai').click()
    await expect(page.getByTestId('key-openai')).toContainText('endet auf 1234')
    await expect(page.locator('body')).not.toContainText('sk-good-key')
    await page.getByTestId('key-open-openai').click()
    await page.getByTestId('key-input-openai').fill('sk-good-key-5678')
    await page.getByTestId('key-save-openai').click()
    await expect(page.getByTestId('key-openai')).toContainText('endet auf 5678')
    await page.getByTestId('key-remove-openai').click()
    await expect(page.getByTestId('key-openai')).toContainText('Nicht verbunden')
    expect(said[0]).toContain('OpenAI Schlüssel entfernen?')
  })

  test('another model and another access for Ace, tested at once', async ({ page }) => {
    await open(page, 'ai')
    await expect(page.getByTestId('ace-model')).toContainText('Claude Opus 5.6')
    await page.getByTestId('ace-model').click()
    await expect(page.getByRole('menuitem', { name: 'Claude Opus 5.6' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Claude Opus 5.5' })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'Ältere Modelle …' }).click()
    await expect(page.getByRole('menuitem', { name: 'Claude Opus 5.5' })).toBeVisible()
    await page.keyboard.press('Escape')
    await pick(page, 'ace-model', 'Claude Sonnet 5.6')
    await expect(page.getByTestId('ace-model')).toContainText('Claude Sonnet 5.6')
    await expect(page.getByTestId('ace-state')).toContainText('Ace hat geantwortet.')
    await page.getByTestId('key-open-openai').click()
    await page.getByTestId('key-input-openai').fill('sk-good-key-1234')
    await page.getByTestId('key-save-openai').click()
    await expect(page.getByTestId('key-openai')).toContainText('endet auf 1234')
    await expect(page.getByTestId('ace-access')).toContainText('Claude Abo') // a key alone changes nothing
    await pick(page, 'ace-access', 'OpenAI Schlüssel')
    await expect(page.getByTestId('ace-access')).toContainText('OpenAI')
    await expect(page.getByTestId('ace-model')).toContainText('GPT 5.2')
    await page.getByTestId('ace-test').click()
    await expect(page.getByTestId('ace-state')).toContainText('Ace hat geantwortet.')
  })

  test('without any AI the widget of the setup is there', async ({ page }) => {
    dialogs(page)
    await open(page, 'ai')
    await page.getByTestId('account-remove-claude').click()
    await expect(page.getByTestId('work-widget-ai').getByTestId('ai-plan')).toBeVisible()
  })
})

test.describe('K2, code', () => {
  test('sign out of GitHub, then sign in again and bring a project', async ({ page }) => {
    const said = dialogs(page)
    await open(page, 'code')
    await expect(page.getByTestId('code-gh')).toContainText('@mara')
    await page.getByTestId('code-sign-out-gh').click()
    await expect(page.getByTestId('code-connected')).toHaveCount(0)
    expect(said[0]).toContain('Von GitHub abmelden?')
    await page.getByTestId('work-open-repos').click()
    await page.getByTestId('git-github').click()
    await page.getByTestId('repo-website').click({ timeout: 15_000 })
    await page.getByTestId('step-action').click()
    await expect(page.getByTestId('project-mara/website')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('code-gh')).toBeVisible()
    await expect(page.getByTestId('work-open-repos')).toBeVisible() // the widget is closed again
    await shot(page, 'settings-code')
  })

  test('GitLab signs in with a code, Bitbucket with the key', async ({ page }) => {
    await open(page, 'code')
    await page.getByTestId('work-open-repos').click()
    await page.getByTestId('git-gitlab').click()
    await expect(page.getByTestId('git-code')).toHaveText('DEMO-1234')
    await expect(page.getByTestId('code-glab')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('git-more').click()
    await page.getByTestId('git-bitbucket').click()
    await page.getByTestId('git-check').click()
    await expect(page.getByTestId('code-connected')).toContainText('Bitbucket', { timeout: 15_000 })
  })

  test('an own server with a token', async ({ page }) => {
    await open(page, 'code')
    await page.getByTestId('token-open').click()
    await page.getByTestId('token-host').fill('gitlab.example.com')
    await expect(page.getByTestId('token-save')).toBeDisabled()
    await page.getByTestId('token-value').fill('glpat-12345678')
    await page.getByTestId('token-save').click()
    await expect(page.getByTestId('code-glab')).toContainText('gitlab.example.com')
  })

  test('a new key warns first and says what is left to do', async ({ page }) => {
    const said = dialogs(page)
    await open(page, 'code')
    await page.getByTestId('ssh-replace').click()
    await expect(page.getByTestId('ssh-outcome')).toContainText('Von selbst getauscht: GitHub')
    await expect(page.getByTestId('ssh-outcome')).toContainText('eigene Server')
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('Von selbst getauscht: GitHub')
  })

  test('removing a project says what would be lost, and a no keeps it', async ({ page }) => {
    const said: string[] = []
    page.on('dialog', (d) => { said.push(d.message()); if (said.length === 1) d.dismiss(); else d.accept() })
    await open(page, 'code')
    const project = page.getByTestId('project-mara/webshop')
    await project.getByRole('button').click()
    await expect.poll(() => said.length).toBe(1)
    for (const text of ['Geänderte Dateien: 2', 'Nicht hochgeladene Commits: 1', '.env', 'Hier arbeitet gerade: Checkout']) expect(said[0]).toContain(text)
    await expect(project).toBeVisible()
    await project.getByRole('button').click()
    await expect(project).toHaveCount(0)
  })

  test('the name in commits stays', async ({ page }) => {
    await open(page, 'code')
    await expect(page.getByTestId('git-name')).toHaveValue('Mara')
    await page.getByTestId('git-name').fill('Mara Beispiel')
    await page.getByTestId('git-email').fill('no address')
    await expect(page.getByTestId('git-save')).toBeDisabled()
    await page.getByTestId('git-email').fill('mara@example.org')
    await page.getByTestId('git-save').click()
    await expect(page.getByTestId('git-save')).toBeDisabled()
    await page.getByTestId('settings-nav-ai').click()
    await page.getByTestId('settings-nav-code').click()
    await expect(page.getByTestId('git-name')).toHaveValue('Mara Beispiel')
    await expect(page.getByTestId('git-email')).toHaveValue('mara@example.org')
  })
})

test.describe('K3, services and skills', () => {
  test('apps and skills are the search of the setup (finder.spec.ts), programs have a list of their own', async ({ page }) => {
    dialogs(page)
    await open(page, 'apps')
    await expect(page.getByTestId('finder-mcps').getByTestId('connection-mcp.linear')).toContainText('Verbunden')
    await shot(page, 'settings-apps')
    await page.getByTestId('settings-nav-skills').click()
    await expect(page.getByTestId('finder-installed')).toContainText('Code Review')
    await expect(page.getByTestId('cli-tools')).toBeVisible()
    // Each repository gets its own, and a skill found below is in its card at once; what is ticked stays.
    await page.getByTestId('skill-head-webshop').click()
    await page.getByTestId('skills-all-webshop').click()
    await page.getByTestId('skill-webshop-accessibility').click()
    await page.getByTestId('finder-search').fill('release-story')
    await page.getByTestId('found-skill.s-release-story').click()
    await page.getByTestId('entry-agree').click()
    await page.getByTestId('entry-action').click()
    await expect(page.getByTestId('skill-webshop-s-release-story')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('skill-webshop-accessibility')).toBeChecked()
    await shot(page, 'settings-skills')
    await page.getByTestId('step-action').click()
    await expect(page.getByText('Gespeichert')).toBeVisible()
  })
})

test.describe('Programs', () => {
  const panel = async (page: Page, id: string) => { await page.getByTestId(`tool-${id}`).getByTestId('tool-sign-in').click(); return page.getByTestId(`program-${id}`) }

  test('the questions of a program are answered in the app, its page opens in a tab', async ({ page }) => {
    dialogs(page)
    await open(page, 'skills')
    await expect(page.getByTestId('tool-cli.gh')).toContainText('mara')
    await page.getByTestId('cli-tools').scrollIntoViewIfNeeded()
    await shot(page, 'programs')
    const infisical = await panel(page, 'cli.infisical')
    await infisical.getByTestId('program-sign-in').click()
    await expect(infisical.getByTestId('program-question')).toContainText('Select your hosting option')
    await shot(page, 'program-question')
    const popup = page.waitForEvent('popup')
    await infisical.getByTestId('program-option-1').click()
    await (await popup).close()
    await expect(infisical.getByTestId('program-answer')).toHaveAttribute('type', 'password')
    await shot(page, 'program-token')
    await infisical.getByTestId('program-answer').fill('a-token')
    await infisical.getByTestId('program-send').click()
    await expect(infisical.getByTestId('program-state-in')).toContainText('mara@example.com')
    await infisical.getByTestId('program-sign-out').click()
    await expect(infisical.getByTestId('program-state-out')).toBeVisible()
  })

  test('install one, sign in with a page alone, remove it', async ({ page }) => {
    dialogs(page)
    await open(page, 'skills')
    await page.getByTestId('tool-cli.vercel').getByTestId('tool-add').click()
    const vercel = await panel(page, 'cli.vercel')
    const popup = page.waitForEvent('popup')
    await vercel.getByTestId('program-sign-in').click()
    await (await popup).close()
    await expect(vercel.getByTestId('program-code')).toHaveText('DEMO-1234')
    await shot(page, 'program-page')
    await expect(vercel.getByTestId('program-state-in')).toBeVisible({ timeout: 10_000 })
    await vercel.getByTestId('tool-remove').click()
    await expect(page.getByTestId('tool-cli.vercel').getByTestId('tool-add')).toBeVisible()
  })

  test('a program of your own needs a look and a yes', async ({ page }) => {
    dialogs(page)
    await open(page, 'skills')
    await page.getByTestId('tool-own').click()
    await page.getByTestId('own-program-text').fill('nothing-here')
    await page.getByTestId('own-program-look').click()
    await expect(page.getByTestId('own-program')).toContainText('nothing-here')
    await expect(page.getByTestId('step-problem')).toBeVisible()
    await page.getByTestId('own-program-text').fill('npm install -g surge')
    await page.getByTestId('own-program-look').click()
    await expect(page.getByTestId('own-program-add')).toBeDisabled()
    await page.getByTestId('entry-agree').click()
    await shot(page, 'program-own')
    await page.getByTestId('own-program-add').click()
    const surge = await panel(page, 'cli.n-surge-demo')
    await expect(surge.getByTestId('program-command')).toHaveValue('surge login')
  })
})

test.describe("K4, the box's browser", () => {
  test('take control, open the stream, hand it back', async ({ page }) => {
    await open(page, 'browser')
    await expect(page.getByTestId('browser-state')).toContainText('Läuft')
    await page.getByTestId('browser-control').click()
    await expect(page.getByTestId('box-browser-open')).toBeVisible()
    await expect(page.getByText('Du steuerst.')).toBeVisible()
    await page.getByTestId('browser-control').click()
    await expect(page.getByTestId('box-browser-open')).toHaveCount(0)
    await expect(page.getByTestId('browser-hand-back')).toHaveCount(0)
  })

  test('sign in to a suggested and to an own website; both stay on the list', async ({ page }) => {
    await open(page, 'browser')
    await page.getByTestId('work-open-browser').click()
    await page.getByTestId('site-LinkedIn').getByRole('button').click()
    await page.getByTestId('site-signed-in').click()
    await page.getByTestId('site-new').fill('kein sinn')
    await expect(page.getByTestId('site-add')).toBeDisabled()
    await page.getByTestId('site-new').fill('app.example.com/login')
    await page.getByTestId('site-add').click()
    await page.getByTestId('site-Example').getByTestId('site-signed-in').click()
    await page.getByTestId('step-action').click()
    await page.getByTestId('work-open-browser').click()
    for (const name of ['LinkedIn', 'Example']) await expect(page.getByTestId(`site-${name}`)).toContainText('Von dir angemeldet')
    await shot(page, 'settings-browser')
  })
})
