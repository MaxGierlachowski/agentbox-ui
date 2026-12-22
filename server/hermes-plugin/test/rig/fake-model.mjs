// A scripted OpenAI-compatible model for tests against a real Hermes: the user's prompt says which tools it calls
// ("CALL: a, b"), one after the other; then it answers with what the tools returned. No model, no network.
import http from 'node:http';

export async function fakeModel() {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ object: 'list', data: [{ id: 'fake-model', object: 'model', context_length: 200000 }] }));
    }
    const body = raw ? JSON.parse(raw) : {};
    requests.push(body);
    const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((x) => x.text || '').join('\n'));
    const at = (body.messages || []).findLastIndex((m) => m.role === 'user' && /CALL:/.test(text(m)));
    const plan = at < 0 ? [] : text(body.messages[at]).match(/CALL: *([^\n]*)/)[1].split(',').map((x) => x.trim()).filter(Boolean);
    const results = (body.messages || []).slice(at + 1).filter((m) => m.role === 'tool').map(text);
    const next = body.tools?.length ? plan[results.length] : null;
    const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 };
    // Tools behind Tool Search are called through its wrapper, like a real model does.
    const listed = (body.tools || []).some((x) => x.function?.name === next);
    const call = next && (listed ? { name: next, args: { id: 'INV-1' } } : { name: 'tool_call', args: { name: next, arguments: { id: 'INV-1' } } });
    const message = call
      ? { role: 'assistant', content: null, tool_calls: [{ id: `call_${results.length + 1}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] }
      : { role: 'assistant', content: plan.length ? `ANSWER ${results.join(' | ')}` : 'ok' };
    const finish = call ? 'tool_calls' : 'stop';
    const base = { id: 'x', created: 1, model: 'fake-model' };
    if (!body.stream) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ...base, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], usage }));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (o) => res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', ...o })}\n\n`);
    send({ choices: [{ index: 0, delta: { ...message, ...(message.tool_calls ? { tool_calls: message.tool_calls.map((c, index) => ({ index, ...c })) } : {}) }, finish_reason: null }] });
    send({ choices: [{ index: 0, delta: {}, finish_reason: finish }], usage });
    res.end('data: [DONE]\n\n');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, requests, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
