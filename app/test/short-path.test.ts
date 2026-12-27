import assert from 'node:assert/strict'
import test from 'node:test'
import { shortPath } from '../src/lib/short-path.ts'

test('the home directory is ~, a long path keeps its end', () => {
  assert.equal(shortPath('/home/dev/projects/bunny-zip'), '~/projects/bunny-zip')
  assert.equal(shortPath('/root'), '~')
  assert.equal(shortPath('/home/dev/work/github.com/acme-studio/acme-site'), '…/acme-studio/acme-site')
  assert.equal(shortPath('/srv/app'), '/srv/app')
})
