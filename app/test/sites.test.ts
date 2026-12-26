import assert from 'node:assert/strict'
import { test } from 'node:test'
import { siteName, siteUrl } from '../src/lib/sites.ts'

test('an address as people write it', () => {
  assert.equal(siteUrl('example.com/login'), 'https://example.com/login')
  assert.equal(siteUrl(' https://example.com '), 'https://example.com/')
  for (const text of ['', 'example', 'my bank', 'javascript:alert(1)', 'file:///etc/passwd']) assert.equal(siteUrl(text), null)
})
test('the name of the service behind an address', () => {
  assert.equal(siteName('https://dashboard.stripe.com/login'), 'Stripe')
  assert.equal(siteName('https://github.com/'), 'GitHub')
  assert.equal(siteName('https://www.amazon.co.uk/'), 'Amazon')
  assert.equal(siteName('https://x.com/'), 'X')
})
