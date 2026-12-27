import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ideasFor, repoOf } from '../src/lib/first-tasks.ts'

const fill = (s: string, vars?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k]))
const repo = (name: string) => ({ id: `p-${name}`, name, color: null, folder: `/home/ada/work/github.com/ada/${name}` })
const standard = { id: 'default', name: 'Default', color: null, folder: null }
const general = ['A', 'B', 'C'].map((text) => ({ text, project: 'default' }))

test('a project is a repo when it was cloned by the box', () => {
  assert.equal(repoOf(repo('webshop')), 'ada/webshop')
  assert.equal(repoOf({ folder: '/home/ada/work/gitlab.com/team/sub/app' }), 'team/sub/app')
  assert.equal(repoOf({ folder: '/home/ada/projects/family' }), undefined)
  assert.equal(repoOf({ folder: '/home/ada/work/notes' }), undefined)
  assert.equal(repoOf(standard), undefined)
})

test('one idea per repo, each in its own project, four at most, one of them for no repo', () => {
  const ideas = ideasFor([standard, repo('webshop'), repo('api'), repo('blog'), repo('docs')], general, fill)
  assert.deepEqual(ideas.map((i) => i.project), ['p-webshop', 'p-api', 'p-blog', 'default'])
  assert.match(ideas[0].text, /webshop/)
  assert.equal(new Set(ideas.map((i) => i.text)).size, 4)
  assert.deepEqual(ideasFor([standard, repo('webshop')], general, fill).map((i) => i.text).slice(1), ['A', 'B', 'C'])
  assert.deepEqual(ideasFor([standard], general, fill), general)
  assert.equal(ideasFor(['a', 'b', 'c', 'd', 'e'].map(repo), [], fill).length, 4)
})
