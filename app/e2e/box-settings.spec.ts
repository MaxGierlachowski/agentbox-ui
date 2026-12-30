// The settings that live on the box (components/settings: AboutWork, SignInGroup, BoxDevices, DataSection, HealthSection,
// AgentIdeas): against a self-hosted box answered by the test, which keeps what the app saves over a reload, and in the demo.
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }
import { selfHosted } from './self-hosted'

declare const Buffer: { from(s: string): never }
declare const process: { env: Record<string, string | undefined> }

async function openSection(page: Page, section: string) {
  await page.goto('/')
  await page.getByTestId('header-settings').click()
  await page.getByTestId(`settings-nav-${section}`).click()
  return page.getByTestId(`settings-section-${section}`)
}

test('parts of the setup this app has no card for do not break the board; Settings show the ones it knows, and the name of the box', async ({ page }) => {
  await selfHosted(page)
  await page.goto('/')
  await expect(page.getByTestId('setup-cards').getByRole('button')).toHaveCount(2)
  await openSection(page, 'overview')
  await expect(page.getByTestId('settings-box')).toContainText('home')
  await expect(page.getByTestId('open-step-repos')).toBeVisible()
  await page.getByTestId('open-step-you').click()
  await expect(page.getByTestId('setup-page-you')).toBeVisible()
})

test('the overview says it is connecting, with the full menu, and "not connected" only once that failed', async ({ page }) => {
  await page.clock.install()
  await selfHosted(page)
  // The box takes its time: neither its events nor its name are there yet.
  await page.route((url) => /\/api\/(events|box\/system\/info)$/.test(url.pathname), () => {})
  await openSection(page, 'overview')
  const box = page.getByTestId('settings-box')
  await expect(box).toContainText('Verbindet …')
  await expect(box).toContainText('Agentbox')
  await expect(box).not.toContainText('127.0.0.1')
  await expect(page.getByTestId('settings-nav-ai')).toBeVisible()
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/overview-connecting.png` })
  await page.clock.fastForward(20_000)
  await expect(box).toContainText('Nicht verbunden')
})

test('Ace\'s page: a new profile shows as his own without a reload', async ({ page }) => {
  await selfHosted(page)
  let mode = 'pending'
  const events = { column: true, turn: true, agent: true, inbox: true, idle: true }
  const consult = { perDay: 10, parallel: 2, timeoutMinutes: 10, cooldownHours: 24, answerChars: 6000 }
  await page.route((url) => url.pathname === '/api/settings', (route) => route.fulfill({ json: {
    settings: { models: { chat: null, systemBot: null }, systemBot: { enabled: true, name: 'Ace', autonomy: 'normal', events, idleHours: 24, debounceSeconds: 45, budgetPerDay: 10, pauseMinutes: 10, dedupeDays: 7, minConfidence: 70, quietHours: null, project: 'default', consult } },
    systemBot: { enabled: true, name: 'Ace', running: false, queued: 0, postsToday: 0, log: [], actions: [], rules: [], memory: null, profile: { name: 'default-ace', mode, error: null } },
  } }))
  await openSection(page, 'bot')
  await expect(page.getByText('Wird angelegt')).toBeVisible()
  mode = 'profile'
  await expect(page.getByText('Eigenes Profil')).toBeVisible()
  await expect(page.getByText('Wird angelegt')).toHaveCount(0)
})

test('K5: rules, instructions and what Ace knows about the owner stay after a reload', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  const box = await selfHosted(page)
  await openSection(page, 'bot')
  const rules = page.getByTestId('work-rule')
  await expect(rules).toHaveCount(1)
  await page.getByTestId('work-rule-new').fill('Immer per Du')
  await page.getByTestId('work-rule-add').click()
  await expect(rules).toHaveCount(2)
  await page.getByTestId('work-rule-ideas').getByRole('button').first().click()
  await expect(rules).toHaveCount(3)
  await rules.nth(0).fill('Antworte in ganzen Sätzen')
  await rules.nth(0).blur()
  await expect.poll(() => box.rules).toEqual(['Antworte in ganzen Sätzen', 'Immer per Du', expect.stringMatching(/^\*\*Mach Kleinigkeiten, ohne zu fragen\.\*\* Klein ist/)])
  await page.getByTestId('work-rule-delete').nth(2).click()
  await expect(rules).toHaveCount(2)

  await page.getByTestId('work-instructions-open').click()
  await page.getByTestId('work-instructions-text').fill('# My own text')
  await page.getByTestId('work-instructions-save').click()
  await expect.poll(() => box.markdown).toBe('# My own text')

  await page.getByTestId('you-name').fill('Mara')
  await page.getByTestId('you-name').blur()
  const role = (id: string) => page.getByTestId(`you-role-${id}`)
  for (const id of ['finance', 'data']) await expect(role(id)).toBeChecked()
  await role('developer').click()
  await role('finance').click()
  await expect.poll(() => box.you.roles).toEqual(['data', 'developer'])
  await page.getByTestId('you-about').fill('Webagentur')
  await page.getByTestId('you-about').blur()
  await page.getByTestId('you-language').click()
  await page.getByRole('menuitem', { name: 'Italienisch' }).click()
  await page.getByTestId('you-timezone').click()
  await page.getByRole('menuitem', { name: 'Asia/Tokyo' }).click()
  await expect.poll(() => box.you).toEqual({ name: 'Mara', roles: ['data', 'developer'], about: 'Webagentur', language: 'Italian', timezone: 'Asia/Tokyo' })

  await openSection(page, 'bot')
  await expect(rules).toHaveCount(2)
  await expect(rules.nth(0)).toHaveValue('Antworte in ganzen Sätzen')
  await expect(page.getByTestId('you-name')).toHaveValue('Mara')
  for (const id of ['data', 'developer']) await expect(role(id)).toBeChecked()
  await expect(role('finance')).not.toBeChecked()
  await expect(page.getByTestId('you-about')).toHaveValue('Webagentur')
  await expect(page.getByTestId('you-language')).toContainText('Italienisch')
  await expect(page.getByTestId('you-timezone')).toContainText('Asia/Tokyo')
  await page.getByTestId('work-instructions-open').click()
  await expect(page.getByTestId('work-instructions-text')).toHaveValue('# My own text')
  await page.getByTestId('work-instructions-reset').click()
  await expect(page.getByTestId('work-instructions-text')).toHaveValue('# Fresh\n')
})

test('text typed while an earlier change is saved is not lost', async ({ page }) => {
  const box = await selfHosted(page)
  let answer = () => {}
  const typed = new Promise<void>((resolve) => { answer = resolve })
  await page.route('**/api/box/onboarding/save', async (route) => { await typed; return route.fallback() }, { times: 1 })
  await openSection(page, 'bot')
  await page.getByTestId('you-role-developer').click()
  await page.getByTestId('you-about').fill('Webagentur')
  answer()
  await expect.poll(() => box.you.roles).toContain('developer')
  await expect(page.getByText('Gespeichert')).toBeVisible()
  await expect(page.getByTestId('you-about')).toHaveValue('Webagentur')
  await page.getByTestId('you-about').blur()
  await expect.poll(() => box.you.about).toBe('Webagentur')
})

test('answering what Ace is used for most in the setup keeps the other kinds of work', async ({ page }) => {
  const box = await selfHosted(page)
  await page.goto('/step/you')
  await expect(page.getByTestId('role-finance')).toBeChecked()
  await page.getByTestId('role-support').click()
  await page.getByTestId('step-action').click()
  await expect.poll(() => box.you.roles).toEqual(['support', 'data'])
})

test('K7: the owner of a self-hosted box changes the password; a wrong one says so', async ({ page }) => {
  const box = await selfHosted(page)
  await openSection(page, 'about')
  await page.getByTestId('password-open').click()
  await page.getByTestId('password-current').fill('nope')
  await page.getByTestId('password-next').fill('too short')
  await expect(page.getByTestId('password-save')).toBeDisabled()
  await page.getByTestId('password-next').fill('three little birds')
  await page.getByTestId('password-save').click()
  await expect(page.getByTestId('password-error')).toHaveText('Das aktuelle Passwort stimmt nicht.')
  await page.getByTestId('password-current').fill('old password here')
  await page.getByTestId('password-save').click()
  await expect(page.getByTestId('sign-in')).toContainText('Dein Passwort ist geändert.')
  expect(box.password).toBe('three little birds')
})

test('K12: the box lists its devices; renaming, removing and pairing stay after a reload', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  const box = await selfHosted(page)
  await openSection(page, 'devices')
  const list = page.getByTestId('settings-devices')
  await expect(list.locator('[data-testid^="device-remove-"]')).toHaveCount(2)
  await expect(page.getByTestId('device-laptop')).toContainText('noch nie benutzt · gekoppelt am 1. Dez. 2026')
  await page.getByTestId('device-rename-laptop').click()
  await page.getByTestId('device-rename-input').fill('Büro')
  await page.getByTestId('device-rename-save').click()
  await expect(page.getByTestId('device-laptop')).toContainText('Büro')
  await page.getByTestId('device-remove-phone').click()
  await expect(page.getByTestId('device-phone')).toHaveCount(0)

  await page.getByTestId('devices-pair').click()
  await expect(page.getByTestId('phone-qr')).toBeVisible()
  await expect(page.getByTestId('pair-command')).toHaveText('agentbox connect 8f3c --code ABCD2345')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/pairing.png` })
  box.devices = [...box.devices, { id: 'new', name: 'Pixel', createdAt: '2026-12-26T10:00:00.000Z', lastSeenAt: null }]
  await expect(page.getByTestId('phone-paired')).toContainText('Pixel ist verbunden')
  await page.getByTestId('phone-paired').getByRole('button', { name: 'Fertig' }).click()

  await openSection(page, 'devices')
  await expect(page.getByTestId('device-laptop')).toContainText('Büro')
  await expect(page.getByTestId('device-new')).toBeVisible()
  await expect(page.getByTestId('device-phone')).toHaveCount(0)
})

/** How much of the box this browser keeps (lib/cache.web.ts). */
const cached = (page: Page) => page.evaluate(() => new Promise<number>((resolve) => {
  const db = indexedDB.open('hermes-cache')
  db.onsuccess = () => {
    const keys = db.result.transaction('entries').objectStore('entries').getAllKeys()
    keys.onsuccess = () => { db.result.close(); resolve(keys.result.length) }
  }
}))

/** This browser gets push from the box; the test cannot subscribe at a real push service. */
const withPush = (page: Page) => page.addInitScript(() => {
  const subscription = { endpoint: 'https://push.example.com/this-browser', unsubscribe: async () => { localStorage.setItem('test_push', 'ended'); return true } }
  navigator.serviceWorker.getRegistration = async () => ({ getNotifications: async () => [], pushManager: { getSubscription: async () => subscription } }) as never
})

for (const told of [true, false]) {
  test(`signing out ends this browser's push and leaves only how the app looks${told ? '' : ', also when the box does not take the push back'}`, async ({ page }) => {
    await selfHosted(page)
    await withPush(page)
    const order: string[] = []
    await page.route('**/api/push/unsubscribe', (r) => { order.push((r.request().postDataJSON() as { endpoint: string }).endpoint); return r.fulfill({ status: told ? 200 : 500, json: { ok: told } }) })
    await page.route('**/auth/logout', (r) => { order.push('logout'); return r.fulfill({ json: { ok: true } }) })
    await page.route('**/login/', (r) => r.fulfill({ contentType: 'text/html', body: 'Sign in page' }))
    await openSection(page, 'about')
    const boxKeys = ['hk_browser_sites', 'hk_sign_in_claude', 'hk_prefs', 'hk_support_contact', 'hk_support_read', 'hk_push', 'hk_push_endpoint', 'hk_tour', 'hk_inbox_source', 'hk_a_key_of_tomorrow']
    await page.evaluate((keys) => { for (const k of [...keys, 'hk_theme', 'someone-elses']) localStorage.setItem(k, k === 'hk_theme' ? 'dark' : '1') }, boxKeys)
    await page.getByTestId('sign-out').click()
    await expect(page.getByText('Sign in page')).toBeVisible()
    expect(order).toEqual(['https://push.example.com/this-browser', 'logout'])
    const left = await page.evaluate(() => ({ ...localStorage }) as Record<string, string>)
    expect(Object.keys(left).filter((k) => boxKeys.includes(k))).toEqual([])
    expect(left).toMatchObject({ test_push: 'ended', hk_theme: 'dark', 'someone-elses': '1' })
  })
}

test('signing out ends the box\'s session and opens its sign in page; a failure says so', async ({ page }) => {
  await selfHosted(page)
  let status = 502
  await page.route('**/auth/logout', (r) => r.fulfill({ status, json: { ok: true } }))
  // The page still lives for a moment: what arrives then must not be kept again.
  await page.route('**/login/', async (r) => { await new Promise((done) => setTimeout(done, 2500)); await r.fulfill({ contentType: 'text/html', body: 'Sign in page' }) })
  await openSection(page, 'about')
  await expect.poll(() => cached(page)).toBeGreaterThan(0)
  await page.getByTestId('sign-out').click()
  await expect(page.getByText('Abmelden hat nicht geklappt. Versuch es noch einmal.')).toBeVisible()
  status = 200
  await page.getByTestId('sign-out').click()
  await expect(page.getByText('Sign in page')).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/login/')
  expect(await cached(page)).toBe(0)
})

test('K9: data goes out as a file and comes back; without Agentbox Cloud there is no template', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await selfHosted(page)
  await openSection(page, 'data')
  const download = page.waitForEvent('download')
  await page.getByTestId('data-download').click()
  expect((await download).url()).toMatch(/\/api\/box\/data\/download$/)
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('data-restore-start').click()
  // Playwright sees no file in a request of WebKit, so the page itself tells what it sends.
  const sent = page.evaluate(() => new Promise<string>((resolve) => {
    const send = window.fetch
    window.fetch = (url, init) => {
      if (init?.body instanceof File) void init.body.text().then(resolve)
      return send(url, init)
    }
  }))
  await (await chooser).setFiles({ name: 'agentbox-home.tar.gz', mimeType: 'application/gzip', buffer: Buffer.from('archive') })
  await expect(page.getByTestId('data-restore')).toContainText('nur diese Assistenten nicht: writer')
  expect(await sent).toBe('archive')
  await expect(page.getByTestId('data-template')).toHaveCount(0)
})

test('K10: health names a problem in plain words, details on a tap, and checks again', async ({ page }) => {
  const box = await selfHosted(page)
  await openSection(page, 'health')
  await expect(page.getByTestId('health-summary')).toContainText('Etwas braucht Aufmerksamkeit.')
  const browser = page.getByTestId('health-service.chrome')
  await expect(browser).toContainText('Browser der Box')
  await expect(browser).not.toContainText('inactive')
  await browser.getByRole('button').click()
  await expect(browser).toContainText('Chrome: inactive')
  await page.getByTestId('health-fingerprint').getByRole('button').click()
  await expect(page.getByTestId('health-box')).toContainText('AA:BB:CC')
  await expect(page.getByTestId('run-r1')).toContainText('Fertig')
  box.checks[0] = { id: 'service.chrome', level: 'ok', message: 'Chrome: healthy' }
  await page.getByTestId('health-again').click()
  await expect(page.getByTestId('health-summary')).toContainText('Alles läuft.')
})

test('a self-hosted box never mentions the Agentbox account', async ({ page }) => {
  await selfHosted(page)
  for (const section of ['overview', 'ai', 'bot', 'agents', 'usage', 'devices', 'connection', 'data', 'health', 'about']) {
    await openSection(page, section)
    await expect(page.getByTestId(`settings-section-${section}`)).toBeVisible()
    await expect(page.getByTestId('settings-shell')).not.toContainText('Agentbox Konto')
  }
})

test('a box from before these settings shows none of them and no error', async ({ page }) => {
  await selfHosted(page)
  await page.route('**/api/box/**', (r) => r.fulfill({ status: 404, json: { json: { message: 'Not found' } } }))
  await openSection(page, 'bot')
  for (const id of ['work-rules', 'work-you']) await expect(page.getByTestId(id)).toHaveCount(0)
  await openSection(page, 'about')
  await expect(page.getByTestId('sign-in')).toHaveCount(0)
  await openSection(page, 'health')
  await expect(page.getByTestId('health-old')).toBeVisible()
  await openSection(page, 'devices')
  await expect(page.getByTestId('devices-proxy-open')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('K6: suggested assistants become profiles', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&settings=agents`)
  await page.getByTestId('agent-ideas-start').click()
  await page.getByTestId('agent-idea-proposals').getByTestId('agent-idea-create').click()
  await expect(page.getByTestId('agent-row-proposals')).toBeVisible()
  await expect(page.getByTestId('agent-idea-proposals')).toHaveCount(0)
  await page.getByTestId('settings-nav-usage').click()
  await page.getByTestId('settings-nav-agents').click()
  await expect(page.getByTestId('agent-row-proposals')).toBeVisible()
  await page.getByTestId('agent-ideas-start').click()
  await expect(page.getByTestId('agent-idea-website-care')).toBeVisible()
  await expect(page.getByTestId('agent-idea-proposals')).toHaveCount(0)
})

test('K7, K8: on Agentbox Cloud one signs in through the account and can save the box as a template', async ({ page, context }) => {
  await context.route('https://app.example.com/**', (r) => r.fulfill({ body: 'template' }))
  await page.goto(`/demo?backend=${APP.version}&settings=about`)
  await expect(page.getByTestId('sign-in')).toContainText('Du meldest dich mit deinem Agentbox Konto an.')
  await expect(page.getByTestId('password-open')).toHaveCount(0)
  await page.getByTestId('settings-nav-data').click()
  const opened = context.waitForEvent('page')
  await page.getByTestId('data-template-open').click()
  expect((await opened).url()).toContain('/templates/new')
})

test('K11: recent activity shows its output, a running one can be cancelled', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&settings=health`)
  const done = page.getByTestId('run-run-2')
  await done.getByRole('button').click()
  await expect(done).toContainText('Alle 4 Werkzeuge sind installiert.')
  const running = page.getByTestId('run-run-3')
  await running.getByRole('button').click()
  await running.getByTestId('run-cancel').click()
  await expect(running).toContainText('Abgebrochen')
})

for (const [form, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } })) {
  test(`${form}: the box settings fit the screen`, async ({ page }) => {
    await page.setViewportSize(viewport)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      for (const section of ['overview', 'bot', 'agents', 'data', 'health', 'about']) {
        await page.goto(`/demo?backend=${APP.version}&setup=1&settings=${section}`)
        await expect(page.getByTestId(section === 'overview' && form !== 'desktop' ? 'settings-sections' : `settings-section-${section}`)).toBeVisible()
        await page.waitForTimeout(500)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${section}-${form}-${colorScheme}.png`, fullPage: true })
      }
    }
  })
}
