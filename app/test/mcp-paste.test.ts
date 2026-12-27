import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePasted, splitCommand, withoutSecrets } from '../src/lib/mcp-paste.ts'

test('reads the usual form of a README and keeps its keys apart', () => {
  const text = '{"mcpServers":{"brave":{"command":"npx","args":["-y","brave-mcp"],"env":{"BRAVE_API_KEY":"abc","REGION":"at"}},"docs":{"url":"https://docs.test/mcp","headers":{"Authorization":"Bearer x"}}}}'
  assert.deepEqual(parsePasted(text), [
    { name: 'brave', server: { transport: 'stdio', command: 'npx', args: ['-y', 'brave-mcp'] }, secrets: { BRAVE_API_KEY: 'abc', REGION: 'at' } },
    { name: 'docs', server: { transport: 'http', url: 'https://docs.test/mcp' }, secrets: { Authorization: 'Bearer x' } },
  ])
})

test('reads a piece without braces, a single entry, other editors and a plain address', () => {
  assert.equal(parsePasted('"time": { "command": "uvx", "args": ["mcp-server-time"] },')[0].name, 'time')
  assert.equal(parsePasted('{"command":"uvx"}')[0].server.transport, 'stdio')
  assert.equal(parsePasted('{"mcp":{"servers":{"a":{"type":"http","url":"https://a.test"}}}}')[0].name, 'a')
  assert.equal(parsePasted(' https://a.test/mcp ').length, 1)
})

test('leaves placeholders empty, so the form asks for them', () => {
  const [found] = parsePasted('{"x":{"command":"npx","env":{"A_KEY":"<your key>","B_KEY":"YOUR_API_KEY","C_KEY":"${C_KEY}"}}}')
  assert.deepEqual(found.secrets, { A_KEY: '', B_KEY: '', C_KEY: '' })
  assert.deepEqual(parsePasted('{"x":{"command":"npx","env":{"A":"ghp_abc_1","B":"sk_live_x"}}}')[0].secrets, { A: 'ghp_abc_1', B: 'sk_live_x' })
})

test('takes keys out of addresses and commands', () => {
  assert.deepEqual(withoutSecrets({ transport: 'http', url: 'https://a.test/mcp?apiKey=s%2F1&team=x' }), {
    server: { transport: 'http', url: 'https://a.test/mcp?apiKey=${API_KEY}&team=x' }, secrets: { API_KEY: 's/1' },
  })
  const args = splitCommand('--api-key s1 --token=s2 --header "Authorization: Bearer s3" --team x')
  assert.deepEqual(withoutSecrets({ transport: 'stdio', command: 'npx', args }), {
    server: { transport: 'stdio', command: 'npx', args: ['--api-key', '${API_KEY}', '--token=${TOKEN}', '--header', 'Authorization:${AUTHORIZATION}', '--team', 'x'] },
    secrets: { API_KEY: 's1', TOKEN: 's2', AUTHORIZATION: 'Bearer s3' },
  })
})

test('anything else is nothing', () => {
  for (const text of ['', 'hello', '[1]', '{"a":1}', '{"mcpServers":{}}']) assert.deepEqual(parsePasted(text), [])
})
