// Settings → Team (components/settings/team) in the demo with a team (lib/demo-team.ts): who sees what, inviting,
// one person, roles, the activity, the own profile and signing in from anywhere.
import { devices, expect, test, type Page } from '@playwright/test'
import { FIXED_ROLES } from '../../shared/rights'
import { selfHosted } from './self-hosted'

const open = async (page: Page, section: string, who = 'team=1') => {
  await page.goto(`/demo?backend=1.0.0&${who}&settings=${section}`)
  return page.getByTestId(`settings-section-${section}`)
}
const nav = (page: Page, section: string) => page.getByTestId(`settings-nav-${section}`)

test.beforeEach(({ page }) => { page.on('dialog', (d) => d.accept()) })

test('without a team there is no Team group', async ({ page }) => {
  await page.goto('/demo?settings=overview')
  await expect(nav(page, 'general')).toBeVisible()
  await expect(nav(page, 'members')).toHaveCount(0)
  await expect(nav(page, 'profile')).toHaveCount(0)
  await expect(nav(page, 'bot')).toBeVisible()
})

test('a viewer sees only what is theirs, and a sentence behind a link to the rest', async ({ page }) => {
  await open(page, 'members', 'team=1&as=viewer')
  await expect(page.getByTestId('no-access')).toBeVisible()
  for (const s of ['profile', 'general', 'devices', 'about']) await expect(nav(page, s)).toBeVisible()
  for (const s of ['members', 'roles', 'activity', 'signin', 'bot', 'usage', 'ai', 'plugins', 'data', 'health']) await expect(nav(page, s)).toHaveCount(0)
})

test('an admin manages the team but not the owner, and gets no backup of all data', async ({ page }) => {
  await open(page, 'members', 'team=1&as=admin')
  await expect(nav(page, 'data')).toHaveCount(0)
  await page.getByTestId('member-person_mara').click()
  await expect(page.getByTestId('person-fixed')).toContainText('Mara ist Besitzer')
  await expect(page.getByTestId('person-role')).toHaveCount(0)
  await expect(page.getByTestId('person-access')).toHaveCount(0)
})

test('inviting somebody: name and role, then the link as a code; renewing and withdrawing', async ({ page }) => {
  await open(page, 'members')
  await page.getByTestId('invite-open').click()
  const dialog = page.getByTestId('invite-dialog')
  await expect(page.getByTestId('invite-create')).toBeDisabled()
  await expect(page.getByTestId('trust-note')).toBeVisible()
  await page.getByTestId('role-choice-viewer').click()
  await expect(page.getByTestId('trust-note')).toHaveCount(0)
  await page.getByTestId('invite-name').fill('Tim')
  await page.getByTestId('projects-some').click()
  await expect(page.getByTestId('invite-create')).toBeDisabled()
  await page.getByTestId('project-default').click()
  await page.getByTestId('invite-create').click()
  await expect(dialog.getByTestId('invite-qr')).toBeVisible()
  await expect(dialog).toContainText('für eine Person, einmal')
  await page.keyboard.press('Escape')
  const row = page.getByTestId('invites').locator('[data-testid^="invite-invite_"]', { hasText: 'Tim' })
  await expect(row).toContainText('Beobachter')
  await row.getByRole('button', { name: 'Neuer Link für Tim' }).click()
  await expect(page.getByTestId('invite-qr')).toBeVisible()
  await page.keyboard.press('Escape')
  await row.getByRole('button', { name: 'Einladung für Tim zurückziehen' }).click()
  await expect(row).toHaveCount(0)
})

test('one person: own rights, back to the role, suspending and removing', async ({ page }) => {
  await open(page, 'members')
  await page.getByTestId('member-person_jonas').click()
  await expect(page).toHaveURL(/#settings\/members\/person_jonas$/)
  await page.getByTestId('person-rights-open').click()
  await expect(page.getByTestId('rights-save')).toBeDisabled()
  await page.getByTestId('right-usage.view').click()
  await page.getByTestId('rights-save').click()
  await expect(page.getByTestId('person-role-text')).toHaveText('Mitglied, angepasst')
  await page.getByTestId('person-rights-reset').click()
  await expect(page.getByTestId('person-role')).toBeVisible()
  await page.getByTestId('person-reset').click()
  await expect(page.getByTestId('reset-link')).toContainText('https://')
  await page.keyboard.press('Escape')
  await page.getByTestId('person-suspend').click()
  await expect(page.getByTestId('person-head')).toContainText('Gesperrt')
  await page.getByTestId('person-suspend').click()
  await expect(page.getByTestId('person-head')).not.toContainText('Gesperrt')
  await page.getByTestId('settings-nav-activity').click()
  await expect(page.getByTestId('settings-section-activity')).toContainText('Mara hat Jonas gesperrt')
  await expect(page.getByTestId('settings-section-activity')).toContainText('Mara hat die Sperre von Jonas aufgehoben')
  await page.getByTestId('settings-nav-members').click()
  await page.getByTestId('member-person_jonas').click()
  await page.getByTestId('person-remove').click()
  await expect(page.getByTestId('members')).toBeVisible()
  await expect(page.getByTestId('member-person_jonas')).toHaveCount(0)
})

test('a device nobody has confirmed is marked and can be removed', async ({ page }) => {
  await open(page, 'members')
  await page.getByTestId('member-person_diana').click()
  await expect(page.getByTestId('device-unconfirmed-diana-laptop')).toBeVisible()
  await page.getByRole('button', { name: '„MacBook“ entfernen' }).click()
  await expect(page.getByTestId('person-device-diana-laptop')).toHaveCount(0)
})

test('somebody from the Cloud team is removed there, not here', async ({ page }) => {
  await open(page, 'members', 'team=cloud')
  await expect(page.getByTestId('team-cloud')).toBeVisible()
  await expect(nav(page, 'signin')).toHaveCount(0)
  await page.getByTestId('member-person_jonas').click()
  await expect(page.getByTestId('person-cloud')).toBeVisible()
  await expect(page.getByTestId('person-remove')).toHaveCount(0)
  await expect(page.getByTestId('person-transfer')).toHaveCount(0)
  await page.getByTestId('person-as-in-cloud').click()
  await expect(page.getByTestId('person-as-in-cloud')).toHaveCount(0)
})

test('a box of the Cloud shows its relay but lets nobody change it', async ({ page }) => {
  await open(page, 'connection', 'team=cloud')
  await expect(page.getByTestId('relay-status')).toContainText('Relay von Agentbox')
  await expect(page.getByTestId('relay-status')).toContainText('Verbunden')
  await expect(page.getByTestId('relay-edit')).toHaveCount(0)
})

test('an own role: created from a fixed one, and deleted with a replacement', async ({ page }) => {
  await open(page, 'roles')
  await expect(page.getByTestId('fixed-roles')).toContainText('nur eigene')
  await page.getByTestId('role-new').click()
  await page.getByTestId('role-base-viewer').click()
  await page.getByTestId('role-name').fill('Zahlen')
  await page.getByTestId('right-usage.view').click()
  await page.getByTestId('rights-save').click()
  await expect(page.getByTestId('own-roles')).toContainText('Zahlen')
  await page.getByTestId('role-role_support').click()
  await page.getByTestId('role-remove').click()
  await page.getByTestId('role-replace').getByTestId('role-choice-viewer').click()
  await page.getByTestId('role-replace-yes').click()
  await expect(page.getByTestId('own-roles')).not.toContainText('Support')
})

test('the activity in sentences, for everybody and for one person', async ({ page }) => {
  const section = await open(page, 'activity')
  await expect(section).toContainText('Diana hat Linear eingerichtet')
  await expect(section).toContainText('nicht mehr dabei')
  await page.getByTestId('activity-person').click()
  await page.getByRole('menuitem', { name: 'Jonas' }).or(page.getByRole('option', { name: 'Jonas' })).first().click()
  await expect(section).not.toContainText('Diana hat')
  await expect(section).toContainText('Jonas hat sich angemeldet')
})

test('my profile: name, and a password that needs the current one', async ({ page }) => {
  await open(page, 'profile')
  await page.getByTestId('profile-name').fill('Mara B.')
  await page.getByTestId('profile-name').press('Enter')
  await expect(page.getByTestId('profile-head')).toContainText('Mara B.')
  await page.getByTestId('settings-nav-members').click()
  await page.getByTestId('team-name').fill('Atelier')
  await page.getByTestId('team-name').press('Enter')
  await page.getByTestId('settings-nav-activity').click()
  await expect(page.getByText('hat das Team in Atelier umbenannt')).toHaveCount(1) // saved once, though Enter also leaves the field
  await page.getByTestId('settings-nav-profile').click()
  await page.getByTestId('password-open').click()
  await page.getByTestId('password-current').fill('wrong')
  await page.getByTestId('password-next').fill('a long new password')
  await page.getByTestId('password-save').click()
  await expect(page.getByTestId('password-error')).toHaveText('Das aktuelle Passwort stimmt nicht.')
  await page.getByTestId('password-current').fill('demo password')
  await page.getByTestId('password-save').click()
  await expect(page.getByTestId('profile-password')).toContainText('Dein Passwort ist gespeichert.')
})

test('the mail server: another server needs its password again', async ({ page }) => {
  await open(page, 'members')
  await page.getByTestId('mail-open').click()
  await page.getByTestId('mail-from').fill('box@example.com')
  await page.getByTestId('mail-host').fill('smtp.example.com')
  await page.getByTestId('mail-password').fill('secret')
  await page.getByTestId('mail-save').click()
  await expect(page.getByTestId('mail-form')).toHaveCount(0)
  await page.getByTestId('mail-open').click()
  await expect(page.getByTestId('mail-save')).toBeEnabled()
  await page.getByTestId('mail-host').fill('mail.example.com')
  await expect(page.getByTestId('mail-save')).toBeDisabled()
  await page.getByTestId('mail-password').fill('other')
  await page.getByTestId('mail-save').click()
  await expect(page.getByTestId('mail-form')).toHaveCount(0)
})

test('notifications: my cards or all of them, only with several people', async ({ page }) => {
  await open(page, 'notifications')
  await expect(page.getByTestId('notify-all')).toHaveAttribute('aria-selected', 'true')
  await page.getByTestId('notify-mine').click()
  await expect(page.getByTestId('notify-mine')).toHaveAttribute('aria-selected', 'true')
  await page.goto('/demo?settings=notifications')
  await expect(page.getByTestId('setting-test-notification')).toBeVisible()
  await expect(page.getByTestId('setting-notify')).toHaveCount(0)
})

test('signing in from anywhere: the check says what is wrong, and the key shows once', async ({ page }) => {
  await open(page, 'signin')
  await expect(page.getByTestId('relay-status')).toContainText('Öffentliches Relay')
  await page.getByTestId('door-domain').fill('https://Certificate.example.com/')
  await page.getByTestId('door-check').click()
  await expect(page.getByTestId('door-certificate')).toContainText('certificate.example.com')
  await expect(page.getByTestId('guide-config')).toContainText('certificate.example.com {')
  await page.getByTestId('door-domain').fill('box.example.com')
  await page.getByTestId('door-check').click()
  await expect(page.getByTestId('door-ok')).toBeVisible()
  await page.getByTestId('guide-cloudflare').click()
  await expect(page.getByTestId('guide-config')).toHaveText('http://127.0.0.1:8080')
  await page.getByTestId('key-make').click()
  await expect(page.getByTestId('key-dialog')).toContainText('0e0e')
  await expect(page.getByTestId('key-dialog')).toContainText('demo-relay-key')
  await page.evaluate(() => { navigator.clipboard.writeText = async (text) => { document.title = text } })
  await page.getByTestId('key-copy').click()
  await expect.poll(() => page.title()).toMatch(/^BOX_ID=(d0)+\s+BOX_KEY=(0e)+\s+RELAY_URL=https:\/\/relay\.example\.com\s+RELAY_TOKEN=demo-relay-key$/)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('door-service')).toContainText('Erstellt am')
  await expect(page.getByTestId('door-service')).not.toContainText('0e0e')
})

test('on a real box: this device is marked, one from before the team too, and pairing says whose it will be', async ({ page }) => {
  await selfHosted(page, { devices: [
    { id: 'laptop', name: 'Laptop', createdAt: '2026-12-01T10:00:00.000Z', lastSeenAt: null, confirmed: true },
    { id: 'phone', name: 'iPhone', createdAt: '2026-12-02T10:00:00.000Z', lastSeenAt: null, confirmed: false },
  ] })
  const mara = { id: 'person_mara', name: 'Mara', email: 'mara@example.com', username: null, color: 'violet', role: 'member', roleName: null, adjusted: false, rights: FIXED_ROLES.member, projects: null, source: 'box', hasPassword: true, team: { name: 'Studio', people: 2, cloud: null }, device: { id: 'laptop', name: 'Laptop', confirmed: true } }
  await page.route((url) => url.pathname === '/api/box/members/me', (route) => route.fulfill({ json: { json: mara } }))
  await page.goto('/#settings/devices')
  await expect(page.getByTestId('device-laptop')).toContainText('Dieses Gerät')
  await expect(page.getByTestId('device-unconfirmed-phone')).toBeVisible()
  await page.getByTestId('devices-pair').click()
  await expect(page.getByTestId('pair-as')).toContainText('als Mara angemeldet')
  await expect(page.getByTestId('pair-invite')).toHaveCount(0) // a member invites nobody
})

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 14']
  test.use(phone)
  test('a person opens as a page of its own and goes back to the list; nothing is wider than the screen', async ({ page }) => {
    await page.goto('/demo?backend=1.0.0&team=1&settings=members')
    await page.getByTestId('member-person_jonas').click()
    await expect(page.getByTestId('person-head')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.getByTestId('person-rights-open').click()
    await page.getByTestId('rights-cancel').click()
    await page.goBack()
    await expect(page.getByTestId('members')).toBeVisible()
  })
})
