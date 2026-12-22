// Renders every icon from one drawing (the Agentbox box, the same as on the product page):
//   node store/graphics/src/icons.mjs            (needs the app's dev dependencies: npm --prefix app ci)
//   npm --prefix desktop-app run icons           (then the desktop app's sizes from src-tauri/app-icon.png)
// CHROME=1 uses the installed Google Chrome instead of Playwright's browser.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const root = path.join(import.meta.dirname, '../../..')
const { chromium } = createRequire(path.join(root, 'app/package.json'))('@playwright/test')

const BRAND = '#615fff'
const mark = (width = 1.8) => `<g fill="none" stroke="#fff" stroke-width="${width}" stroke-linejoin="round"><path d="M16 7.5 24 11.75v8.5L16 24.5l-8-4.25v-8.5L16 7.5Z"/><path d="M8 11.75 16 16l8-4.25M16 16v8.5"/></g>`
const svg = (body, box = '0 0 32 32') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${body}</svg>`
const rounded = svg(`<rect width="32" height="32" rx="8" fill="${BRAND}"/>${mark()}`)
// Full bleed: iOS, both stores and Android's launcher cut their own corners.
const bleed = svg(`<rect width="32" height="32" fill="${BRAND}"/>${mark()}`)
// Android's adaptive icon shows the middle 72 of 108 units: there the mark is as large as on the tile.
const adaptive = svg(mark(), '-8 -8 48 48')
// Small, one colour (status bar, menu bar): cropped to the mark, a little stronger.
const glyph = svg(mark(2.2), '5 5 22 22')

fs.writeFileSync(path.join(root, 'app/public/favicon.svg'), rounded + '\n')
const jobs = [
  [bleed, 1024, 'app/assets/images/icon.png'],
  [rounded, 1024, 'app/assets/images/splash-icon.png', true],
  [adaptive, 1024, 'app/assets/images/android-icon-foreground.png', true],
  [adaptive, 1024, 'app/assets/images/android-icon-monochrome.png', true],
  [glyph, 96, 'app/assets/images/notification-icon.png', true],
  [bleed, 180, 'app/public/apple-touch-icon.png'],
  [bleed, 192, 'app/public/icon-192.png'],
  [bleed, 512, 'app/public/icon-512.png'],
  [bleed, 1024, 'store/graphics/icon-1024.png'],
  [bleed, 512, 'store/graphics/icon-512.png'],
  [rounded, 1024, 'desktop-app/src-tauri/app-icon.png', true],
  [glyph, 44, 'desktop-app/src-tauri/icons/tray-template.png', true],
  [adaptive, 1024, 'automotive/app/src/main/res/drawable-nodpi/ic_launcher_foreground.png', true],
  [adaptive, 1024, 'automotive/app/src/main/res/drawable-nodpi/ic_launcher_monochrome.png', true],
]
const browser = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {})
for (const [source, size, out, transparent = false] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${source}`)
  await page.screenshot({ path: path.join(root, out), omitBackground: transparent })
  await page.close()
  console.log(out)
}
await browser.close()
