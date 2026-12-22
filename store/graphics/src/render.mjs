// Renders the graphics that contain the product name (store/README.md "Graphics"):
//   node store/graphics/src/render.mjs   (needs the app's dev dependencies: npm --prefix app ci)
// Saved as RGB without alpha (via JPEG and back with sips, macOS), as the stores want.
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const here = import.meta.dirname
const { chromium } = createRequire(path.join(here, '../../../app/package.json'))('@playwright/test')
const jobs = [
  ['feature-graphic.html', 1024, 500, path.join(here, '../feature-graphic.png')],
  ['og.html', 1200, 630, path.join(here, '../../../site/assets/og.png')],
]
const browser = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {})
for (const [html, width, height, out] of jobs) {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.goto(pathToFileURL(path.join(here, html)).href)
  await page.evaluate(() => document.fonts.ready)
  const jpg = `${out}.jpg`
  await page.screenshot({ path: jpg, type: 'jpeg', quality: 100 })
  execFileSync('sips', ['-s', 'format', 'png', jpg, '--out', out], { stdio: 'ignore' })
  execFileSync('rm', [jpg])
  console.log(out)
  await page.close()
}
await browser.close()
