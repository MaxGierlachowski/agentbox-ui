// node --test (Node strips the types): the support chat's Chatwoot client (lib/support-api.ts) against a fake inbox.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { supportApi, UnknownContact } from '../src/lib/support-api.ts'

const INBOX = 'https://support.test/public/api/v1/inboxes/abc'

/** Answers "METHOD /path" from a table and records the calls. */
function fakeInbox(answers: Record<string, unknown>) {
  const calls: { route: string; body: unknown }[] = []
  const fetchFn = async (url: string, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${url.slice(INBOX.length)}`
    calls.push({ route, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    return route in answers ? Response.json(answers[route]) : new Response('', { status: 404 })
  }
  return { api: supportApi(INBOX, fetchFn as typeof fetch), calls }
}

test('messages: all conversations by time, without private notes and activity messages', async () => {
  const { api } = fakeInbox({
    'GET /contacts/me/conversations': [{ id: 2, status: 'open' }, { id: 1, status: 'resolved' }],
    'GET /contacts/me/conversations/1/messages': [{ id: 10, content: 'Hi', message_type: 0, created_at: 100 }, { id: 11, content: 'Hello', message_type: 1, created_at: 110, sender: { name: 'Max' } }],
    'GET /contacts/me/conversations/2/messages': [{ id: 20, content: 'note', message_type: 1, created_at: 200, private: true }, { id: 21, content: 'resolved', message_type: 2, created_at: 210 }, { id: 22, content: 'Again', message_type: 0, created_at: 220 }],
  })
  assert.deepEqual(await api.messages('me'), [
    { id: 10, text: 'Hi', fromTeam: false, author: null, at: 100 },
    { id: 11, text: 'Hello', fromTeam: true, author: 'Max', at: 110 },
    { id: 22, text: 'Again', fromTeam: false, author: null, at: 220 },
  ])
})

test('send: into the open conversation', async () => {
  const { api, calls } = fakeInbox({
    'GET /contacts/me/conversations': [{ id: 1, status: 'resolved' }, { id: 2, status: 'open' }],
    'POST /contacts/me/conversations/2/messages': {},
  })
  await api.send('me', 'Hi')
  assert.deepEqual(calls.at(-1), { route: 'POST /contacts/me/conversations/2/messages', body: { content: 'Hi' } })
})

test('send: a new conversation when the last one is resolved', async () => {
  const { api, calls } = fakeInbox({
    'GET /contacts/me/conversations': [{ id: 1, status: 'resolved' }],
    'POST /contacts/me/conversations': { id: 3, status: 'open' },
    'POST /contacts/me/conversations/3/messages': {},
  })
  await api.send('me', 'Hi')
  assert.equal(calls.at(-1)?.route, 'POST /contacts/me/conversations/3/messages')
})

test('a contact deleted on the server is reported as such', async () => {
  await assert.rejects(fakeInbox({}).api.messages('gone'), UnknownContact)
})
