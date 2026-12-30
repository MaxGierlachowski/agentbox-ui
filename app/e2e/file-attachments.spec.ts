// Files of any type in the composer (lib/attachments.ts) against the demo backend (lib/demo.ts): the
// desktop's file dialog, paste / drop and the phone's "attach" sheet; a chip per file (type icon, name,
// size, remove), the file card in the thread after sending and the PDF preview it opens. Too large files
// are refused with a toast. With SHOTS_DIR set, screenshots of the composer, the sent message and the
// preview at 1440×900 and 390×844: $SHOTS_DIR/<project>-<size>-<view>.png (docs/images/file-attachments/).
import { expect, test, type Page } from '@playwright/test'

const SHOTS = process.env.SHOTS_DIR
const FIXED = new Date('2026-12-14T10:00:00+01:00')

/** A small, valid one-page PDF with a heading and two lines (pdf.js draws it). */
function pdf(lines: string[]): Buffer {
  const text = lines.map((l, i) => `BT /F1 ${i ? 12 : 20} Tf 72 ${720 - i * 28} Td (${l}) Tj ET`).join('\n')
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
const OFFER = { name: 'Angebot Q1 2027.pdf', mimeType: 'application/pdf', buffer: pdf(['Angebot Q1 2027', 'Hosting, Wartung und Support', 'Summe: 4.800 EUR']) }

async function openThread(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?thread=demo-files')
  await expect(page.getByText('q3-report.pdf').first()).toBeVisible()
}
const composer = (page: Page) => page.getByPlaceholder('Antworten …').filter({ visible: true })
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }) }

test('desktop: the file dialog attaches a PDF as a chip; sent, it is a card that opens the PDF preview', async ({ page }, info) => {
  await openThread(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByLabel('Anhängen').filter({ visible: true }).click()
  const fc = await chooser
  expect(fc.isMultiple()).toBe(true)
  await fc.setFiles(OFFER)
  const chip = page.getByTestId('composer-file')
  await expect(chip).toHaveCount(1)
  await expect(chip).toContainText('Angebot Q1 2027.pdf')
  await expect(chip).toContainText(/\d+ B|KB/)
  await composer(page).fill('Bitte prüfen und zusammenfassen')
  await shot(page, `${info.project.name}-1440-composer`)

  await page.getByLabel('Senden').filter({ visible: true }).click()
  await expect(chip).toHaveCount(0)
  const card = page.getByRole('button', { name: 'Datei Angebot Q1 2027.pdf öffnen' })
  await expect(card).toBeVisible()
  await expect(card).toContainText('PDF')
  await expect(page.getByText('Bitte prüfen und zusammenfassen', { exact: true }).filter({ visible: true })).toBeVisible()
  await shot(page, `${info.project.name}-1440-sent`)

  await card.click()
  await expect(page.getByTestId('pdf-pages')).toBeVisible()
  await expect(page.locator('[data-page]')).toHaveCount(1)
  await expect(page.getByText('1 / 1')).toBeVisible()
  await page.waitForTimeout(500)
  await shot(page, `${info.project.name}-1440-preview`)
})

test('desktop: dropped and pasted files land in the composer, images as thumbnails, the rest as chips', async ({ page }) => {
  await openThread(page)
  const box = composer(page)
  await box.click()
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const put = async (type: 'drop' | 'paste', files: { name: string; type: string; b64: string }[]) => box.evaluate((el, { type, files }) => {
    const dt = new DataTransfer()
    for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }))
    if (type === 'drop') el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    else el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, { type, files })
  // Paste: an image becomes a thumbnail, a text file a chip.
  await put('paste', [{ name: 'shot.png', type: 'image/png', b64: PNG }, { name: 'notiz.txt', type: 'text/plain', b64: btoa('hallo') }])
  await expect(page.getByLabel('Bild entfernen')).toHaveCount(1)
  await expect(page.getByTestId('composer-file')).toHaveCount(1)
  await page.getByLabel('Bild entfernen').click()
  await page.getByLabel('Datei notiz.txt entfernen').click()
  await expect(page.getByTestId('composer-file')).toHaveCount(0)
  await put('drop', [{ name: 'zahlen.csv', type: 'text/csv', b64: btoa('a,b\n1,2\n') }, { name: 'backup.zip', type: 'application/zip', b64: btoa('PK\u0005\u0006') }])
  await expect(page.getByTestId('composer-file')).toHaveCount(2)
  await expect(page.getByTestId('composer-file').first()).toContainText('zahlen.csv')
  // Removing one keeps the other.
  await page.getByLabel('Datei zahlen.csv entfernen').click()
  await expect(page.getByTestId('composer-file')).toHaveCount(1)
  await expect(page.getByTestId('composer-file')).toContainText('backup.zip')
  await page.getByLabel('Senden').filter({ visible: true }).click()
  await expect(page.getByRole('button', { name: 'Datei backup.zip öffnen' })).toBeVisible()
  await expect(page.getByText('(Sprachnachricht)')).toHaveCount(0)
})

test('desktop: a file over 25 MB is refused with a toast, nothing is attached', async ({ page }) => {
  await openThread(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByLabel('Anhängen').filter({ visible: true }).click()
  await (await chooser).setFiles({ name: 'riesig.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(26 * 1024 * 1024) })
  await expect(page.getByText('riesig.pdf ist größer als 25 MB und wurde nicht angehängt')).toBeVisible()
  await expect(page.getByTestId('composer-file')).toHaveCount(0)
})

test('desktop: the new chat attaches a file; its input stays in the page while the dialog is open', async ({ page }) => {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Neuer Chat' }).filter({ visible: true }).first().click()
  const open = async () => {
    const chooser = page.waitForEvent('filechooser')
    await page.getByLabel('Anhängen').filter({ visible: true }).click()
    return chooser
  }
  const fc = await open()
  // WebKit may garbage-collect a loose input and then drops the choice without any event (lib/file-dialog.ts).
  await expect(page.locator('input[type=file]')).toHaveCount(1)
  await fc.setFiles(OFFER)
  await expect(page.getByTestId('composer-file')).toContainText('Angebot Q1 2027.pdf')
  await expect(page.locator('input[type=file]')).toHaveCount(0)

  // A file that cannot be read says so, from the dialog and when dropped.
  await page.evaluate(() => { FileReader.prototype.readAsDataURL = () => { throw new Error('nicht lesbar') } })
  await (await open()).setFiles({ ...OFFER, name: 'kaputt.pdf' })
  const failed = page.getByText('Datei nicht verfügbar: nicht lesbar')
  await expect(failed).toHaveCount(1)
  // On top of the new chat's backdrop: what lies at its place is the notice itself.
  expect(await failed.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })).toBe(true)
  await page.getByPlaceholder('Worum geht es?').evaluate((el) => {
    const dt = new DataTransfer()
    dt.items.add(new File(['x'], 'kaputt.txt', { type: 'text/plain' }))
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await expect(failed).toHaveCount(2)
  await expect(page.getByTestId('composer-file')).toHaveCount(1)
})

test('phone: "attach" offers photo or file; the file goes as a card and opens the preview', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await openThread(page)
  await page.getByLabel('Anhängen').filter({ visible: true }).click()
  await expect(page.getByText('Foto oder Bild')).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.getByText('Datei (PDF, Dokument …)').click()
  await (await chooser).setFiles(OFFER)
  await expect(page.getByTestId('composer-file')).toContainText('Angebot Q1 2027.pdf')
  await composer(page).fill('Bitte prüfen')
  await page.waitForTimeout(300)
  await shot(page, `${info.project.name}-390-composer`)

  await page.getByLabel('Senden').filter({ visible: true }).click()
  const card = page.getByRole('button', { name: 'Datei Angebot Q1 2027.pdf öffnen' })
  await expect(card).toBeVisible()
  await card.scrollIntoViewIfNeeded()
  await shot(page, `${info.project.name}-390-sent`)
  await card.click()
  await expect(page.getByTestId('pdf-pages')).toBeVisible()
  await expect(page.getByText('1 / 1')).toBeVisible()
  await page.waitForTimeout(500)
  await shot(page, `${info.project.name}-390-preview`)
  await ctx.close()
})
