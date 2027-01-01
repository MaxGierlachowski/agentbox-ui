// A tool call's state in a chat (src/tool-status.mjs): Hermes' own verdict on a stored result ('done' / 'error'),
// and 'running' for a call of the running turn that has no result row yet. End to end through the real server,
// state.db and a fake Hermes gateway for the live turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { toolFailed } from '../src/tool-status.mjs';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

test('toolFailed follows Hermes: exit codes, error keys, landed writes, refusals and declines', () => {
  assert.equal(toolFailed('terminal', '{"output": "ok", "exit_code": 0}'), false);
  assert.equal(toolFailed('terminal', '{"output": "", "exit_code": 2, "error": "boom"}'), true);
  assert.equal(toolFailed('terminal', '{"output": "no code"}'), false);
  assert.equal(toolFailed('read_file', '{"error": "File not found"}'), true);
  assert.equal(toolFailed('web_search', '{"success": false, "message": "quota"}'), true);
  assert.equal(toolFailed('web_extract', '{"results": [{"url": "a", "error": null, "content": "x"}]}'), false);
  assert.equal(toolFailed('web_extract', '{"results": [{"url": "a", "error": "403"}, {"url": "b", "error": "404"}]}'), true);
  assert.equal(toolFailed('delegate_task', '{"status": "failed"}'), true);
  assert.equal(toolFailed('write_file', '{"bytes_written": 12}'), false);
  assert.equal(toolFailed('patch', '{"success": true, "diff": "\\"error\\": x"}'), false);
  assert.equal(toolFailed('search_files', '{"guardrail_refusal": true, "error": "same search again"}'), false);
  assert.equal(toolFailed('cronjob', '{"declined": true, "error": "the user said no"}'), false);
  assert.equal(toolFailed('terminal', '{"user_summary": "Denied", "exit_code": null}'), true);
  assert.equal(toolFailed('skill_view', 'Error: no such skill'), true);
  assert.equal(toolFailed('skill_view', '# A skill\nNo errors here'), false);
  assert.equal(toolFailed('todo', null), false);
});

const TOKEN = 'test-token-tool-status';
const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
const call = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } });
const transcript = [
  { role: 'user', content: 'Build it' },
  { role: 'assistant', content: '', toolCalls: [call('c1', 'terminal', { command: 'npm run build' }), call('c2', 'read_file', { path: 'package.json' }), call('c3', 'terminal', { command: 'npm test' })] },
  { role: 'tool', content: '{"output": "built", "exit_code": 0}', toolName: 'terminal', toolCallId: 'c1' },
  { role: 'tool', content: '{"error": "File not found"}', toolName: 'read_file', toolCallId: 'c2' },
];

async function until(srv, fn, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out:\n${srv.log()}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}

test('a chat\'s tool rows carry their state: done, error, and running while the turn runs', async () => {
  let started;
  const srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [{ id: 'build', messages: transcript }],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes')); },
  });
  const gw = await started;
  const thread = async () => (await (await fetch(`${srv.base}/api/sessions/build`, { headers: auth })).json()).messages.filter((m) => m.role === 'tool');
  try {
    await until(srv, async () => (await (await fetch(`${srv.base}/api/health`, { headers: auth })).json()).gateway);
    // No turn runs: the call without a result is not shown (it was cut off), the others have Hermes' verdict.
    assert.deepEqual((await thread()).map((m) => [m.toolName, m.status, m.callId]), [['terminal', 'done', 'c1'], ['read_file', 'error', 'c2']]);

    // The turn runs: the open call shows as running, after the ones that finished.
    gw.emit({ type: 'message.start', session_id: 'build', payload: {} });
    const rows = await until(srv, async () => { const r = await thread(); return r.length === 3 && r; });
    assert.deepEqual(rows.map((m) => [m.toolName, m.status, m.summary]), [['terminal', 'done', 'npm run build'], ['read_file', 'error', 'package.json'], ['terminal', 'running', 'npm test']]);
    assert.equal(rows[2].callId, 'c3');

    // The live event of a call that starts carries the same id, so the app can match it with the stored row.
    const events = await fetch(`${srv.base}/api/events`, { headers: auth });
    const reader = events.body.getReader();
    gw.emit({ type: 'tool.start', session_id: 'build', payload: { tool_id: 'c4', name: 'terminal', preview: 'npm run lint' } });
    let seen = '';
    await until(srv, async () => {
      const { value } = await reader.read();
      seen += new TextDecoder().decode(value);
      return seen.includes('"callId":"c4"');
    });
    assert.match(seen, /"status":"running"/);
    await reader.cancel();
  } finally { await gw.close(); await srv.stop(); }
});
