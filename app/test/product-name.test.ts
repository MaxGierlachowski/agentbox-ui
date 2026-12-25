// node --test: no text a user sees says "Hermes" (docs/legacy-identifiers.md). Checks string literals, templates and
// JSX text, so comments and identifiers may use the word; lower case (`hermes gateway restart`, ~/.hermes) is a
// command or a path and passes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { productText } from '../../server/src/i18n.mjs'

const ROOT = path.join(import.meta.dirname, '../..')
const WORD = /\bHermes\b/

const CODE = ['app/src', 'shared', 'server/src', 'server/plugins', 'server/bin', 'server/server.mjs']
/** Resources without comments that could trip the check: read as plain text. */
const TEXT = [
  'app/locales', 'app/public', 'automotive/app/src/main/res', 'desktop-app/src-tauri/tauri.conf.json',
  'server/plugins', 'store/metadata/ios/de-DE', 'store/metadata/ios/en-US', 'store/metadata/android', 'store/graphics/src',
]
/** Literals that are no text for a user: `file: literal`. */
const ALLOWED = new Set(['server/src/hermes-ws.mjs: X-Hermes-Gateway-Ticket'])

function files(entry: string, ext: RegExp): string[] {
  const abs = path.join(ROOT, entry)
  if (fs.statSync(abs).isFile()) return ext.test(entry) ? [entry] : []
  return fs.readdirSync(abs).filter((n) => n !== 'node_modules').flatMap((n) => files(path.join(entry, n), ext))
}

function literals(name: string, source: string) {
  const kind = name.endsWith('.tsx') ? ts.ScriptKind.TSX : name.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, kind)
  const found: { line: number; text: string }[] = []
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      if (WORD.test(node.text)) found.push({ line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.text.trim() })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

test('string literals and JSX text of the app and the backend', () => {
  const hits = CODE.flatMap((dir) => files(dir, /\.(tsx?|mjs)$/)).flatMap((name) =>
    literals(name, fs.readFileSync(path.join(ROOT, name), 'utf8'))
      .filter((l) => !ALLOWED.has(`${name}: ${l.text}`))
      .map((l) => `${name}:${l.line}: ${l.text.slice(0, 160)}`))
  assert.deepEqual(hits, [], 'say Agentbox (the product) or Ace (the assistant)')
})

test('manifests, plugin descriptions, native strings and store listings', () => {
  const hits = TEXT.flatMap((dir) => files(dir, /\.(json|xml|html|webmanifest|md|txt)$/)).flatMap((name) =>
    fs.readFileSync(path.join(ROOT, name), 'utf8').split('\n')
      .flatMap((line, i) => (WORD.test(line) ? [`${name}:${i + 1}: ${line.trim().slice(0, 160)}`] : [])))
  assert.deepEqual(hits, [], 'say Agentbox (the product) or Ace (the assistant)')
})

test('the check sees literals, templates and JSX, not comments', () => {
  const source = "// Hermes\nconst hermes = 'Ask Hermes'\nconst b = `Hermes ${hermes} Hermes`\nconst c = <A>Hermes</A>\n"
  assert.deepEqual(literals('x.tsx', source).map((l) => l.line), [2, 3, 3, 4])
})

test('productText: errors of the gateway name the product, commands and paths stay', () => {
  assert.equal(productText('Hermes Agent is busy; run `hermes gateway restart`'), 'Agentbox is busy; run `hermes gateway restart`')
  assert.equal(productText('cannot read /srv/Hermes/config.yaml'), 'cannot read /srv/Hermes/config.yaml')
})
