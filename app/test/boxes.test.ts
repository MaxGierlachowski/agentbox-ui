import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { EN } from '../../shared/i18n-en.ts'
import { BOXES } from '../../shared/i18n/boxes.ts'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the texts of connected boxes change no other text', () => {
  for (const [de, en] of Object.entries(BOXES)) assert.equal(EN[de], en, de)
  const others = read('../../shared/i18n-en.ts') + ['finder', 'people', 'programs', 'settings', 'setup', 'suggestions', 'team', 'work'].map((f) => read(`../../shared/i18n/${f}.ts`)).join('')
  assert.deepEqual(Object.keys(BOXES).filter((de) => others.includes(`\n  '${de}':`) || others.includes(`\n  "${de}":`)), [])
})

test('no text uses a word people do not know, and every placeholder is in both languages', () => {
  for (const [de, en] of Object.entries(BOXES)) {
    assert.doesNotMatch(`${de} ${en}`, /hermes|iroh|token|rbac|permission|peer/i)
    const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
    assert.deepEqual(names(de), names(en), de)
  }
})

test('every text the library and the settings use is translated', () => {
  const pages = ['BoxesSection.tsx', 'BoxPage.tsx', 'BoxLinkHost.tsx', 'dialogs.tsx', 'data.ts'].map((f) => `../src/components/settings/boxes/${f}`)
  const used = [...['../src/lib/boxes.ts', ...pages].map(read).join('').matchAll(/\bt\('([^']+)'/g)].map((m) => m[1])
  assert.ok(used.length > 15)
  assert.deepEqual(used.filter((de) => !EN[de]), [])
})

test('while Ace only suggests, no text about what is released promises that he answers alone', () => {
  const suggests = read('../src/lib/boxes.ts').match(/export function releaseTexts[\s\S]*?\n    : \{([\s\S]*?)\n      \}/)![1]
  const texts = [...suggests.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1])
  assert.equal(texts.length, 6)
  for (const de of texts) assert.doesNotMatch(`${de} ${EN[de]}`, /selbst|antwortet|on his own|asks you/, de)
})
