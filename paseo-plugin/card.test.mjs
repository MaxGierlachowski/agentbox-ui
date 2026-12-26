import { test } from 'node:test'
import assert from 'node:assert/strict'
import client from './index.client.ts'
import server from './index.server.ts'

test('both contributions return cleanup functions and the command sends only the workspace ID', async () => {
  let command, contract
  const dispose = () => {}
  const closeClient = client({ addCommandCenterItem(item) { command = item; return dispose } })
  const closeServer = server({ handle(method) { contract = method; return dispose } })
  assert.equal(typeof closeClient, 'function')
  assert.equal(typeof closeServer, 'function')
  assert.equal(command.context, 'workspace')
  let sent
  await command.onSelect({
    workspace: { ref: { id: 'release' } },
    rpc(method, input) { assert.equal(method, contract); sent = input },
  })
  assert.deepEqual(sent, { workspaceId: 'release' })
  closeClient()
  closeServer()
})
