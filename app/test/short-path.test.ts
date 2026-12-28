import assert from 'node:assert/strict'
import test from 'node:test'
import { foldersText, shortPath } from '../src/lib/short-path.ts'

test('the home directory is ~, a long path keeps its end', () => {
  assert.equal(shortPath('/home/dev/projects/bunny-zip'), '~/projects/bunny-zip')
  assert.equal(shortPath('/root'), '~')
  assert.equal(shortPath('/home/dev/work/github.com/acme-studio/acme-site'), '…/acme-studio/acme-site')
  assert.equal(shortPath('/srv/app'), '/srv/app')
})

test('a project with several folders shows their names, else its folder', () => {
  const folder = '/home/ada/work/github.com/ada/app'
  assert.equal(foldersText({ folder, folders: [folder, '/home/ada/work/github.com/ada/app-ui'] }), 'app, app-ui')
  assert.equal(foldersText({ folder, folders: [folder] }), shortPath(folder))
  assert.equal(foldersText({ folder }), shortPath(folder), 'an older backend')
  assert.equal(foldersText({ folder: null }), undefined)
})
