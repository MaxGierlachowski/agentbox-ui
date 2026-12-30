import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanDomain, guideConfig, isDomain } from '../src/components/settings/team/door-guide.ts'

test('a pasted address becomes a domain', () => {
  assert.equal(cleanDomain(' https://Box.Example.com/path?x=1 '), 'box.example.com')
  for (const ok of ['box.example.com', 'a-b.example.org']) assert.ok(isDomain(ok), ok)
  for (const bad of ['', 'box', '192.168.1.50', 'box.example.com:8443', '-a.example.com', 'a b.example.com']) assert.ok(!isDomain(bad), bad)
})

test('the guide passes on the name of the domain and skips TLS only towards the local network', () => {
  const lan = { lan: 'https://192.168.1.50:8443', local: 'http://127.0.0.1:8080' }
  assert.match(guideConfig('caddy', 'box.example.com', lan), /header_up Host \{hostport\}[\s\S]*tls_insecure_skip_verify/)
  assert.doesNotMatch(guideConfig('caddy', 'box.example.com', { ...lan, lan: null }), /tls_insecure/)
  // Written out: with $host, whoever sends another name would get all of the box.
  assert.match(guideConfig('nginx', 'box.example.com', lan), /proxy_set_header Host box\.example\.com;/)
  assert.equal(guideConfig('cloudflare', 'box.example.com', lan), lan.local)
})
