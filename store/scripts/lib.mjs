// Shared helpers for the store upload scripts: read store.json, the listing texts and the screenshots.
// No dependencies; Node 22+ (fetch, crypto).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const storeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const config = JSON.parse(fs.readFileSync(path.join(storeDir, 'store.json'), 'utf8'))

/** Fields marked `<!-- field: key max=n -->` followed by a ```text block. */
export function readFields(file) {
  const text = fs.readFileSync(path.join(storeDir, file), 'utf8')
  const fields = {}
  const re = /<!-- field: ([\w.-]+) max=(\d+) -->\s*```text\n([\s\S]*?)\n```/g
  for (const [, key, max, value] of text.matchAll(re)) {
    if (value.length > Number(max)) throw new Error(`${file}: ${key} has ${value.length} characters (max ${max})`)
    fields[key] = value
  }
  // URL table rows: | label | https://… |
  const urls = [...text.matchAll(/^\|[^|]*\|\s*(https:\/\/\S+)\s*\|$/gm)].map((m) => m[1])
  fields.supportUrl = urls[0]
  fields.privacyUrl = urls[1]
  fields.marketingUrl = urls[2]
  return fields
}

/** Texts per store locale, e.g. { 'en-US': { 'apple.name': …, description: … } }. */
export function listings() {
  return Object.fromEntries(Object.entries(config.locales).map(([locale, file]) => [locale, readFields(file)]))
}

export function reviewNotes() {
  return readFields('review-notes.md')
}

/** Screenshot files for a device folder and locale, light ones first, then by name. */
export function screenshots(device, locale) {
  const dir = path.join(storeDir, 'screenshots', device, locale)
  if (!fs.existsSync(dir)) return []
  const rank = (f) => (f.startsWith('light') ? 0 : 1)
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(png|jpe?g)$/i.test(f))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((f) => path.join(dir, f))
}

export function env(name) {
  const value = process.env[name]
  if (!value) throw new Error(`missing environment variable ${name}`)
  return value
}

export const only = (process.env.STORE_ONLY || 'all').split(',') // texts, screenshots, all
export const wants = (part) => only.includes('all') || only.includes(part)
