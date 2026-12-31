// What axe finds on a page (WCAG 2.1 A and AA).
import type { Page } from '@playwright/test'
import type { AxeResults } from 'axe-core'

export async function violations(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  // Text that is still fading in has less contrast than it will have a moment later, and so has the button just clicked
  // while the pointer rests on it: WebKit ends the hover some time after a dialog covers the button.
  await page.mouse.move(0, 0)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)))
  const { violations } = await page.evaluate(() => (window as unknown as { axe: { run: (root: Document, options: object) => Promise<AxeResults> } }).axe.run(document, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    rules: Object.fromEntries([
      'nested-interactive', // Rows open a chat and hold its actions (archive, snooze).
      'label-content-name-mismatch', // Some buttons say more than they show.
      'aria-progressbar-name', // A spinner stands where the content or the icon of a named button comes.
    ].map((id) => [id, { enabled: false }])),
  }))
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 200)).join('\n')}`)
}
