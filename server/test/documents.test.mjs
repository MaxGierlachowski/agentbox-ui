// Documents from the composer (src/documents.mjs): stored under their own name where Hermes reads them,
// announced with Hermes' own note, shown in the thread as a file card that opens the preview. End to end
// through the real server and a fake Hermes gateway (helpers/fake-gateway.mjs) that writes each submitted
// turn into state.db the way Hermes does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDocuments, base64Bytes, checkFiles, documentNote, MAX_FILE_BYTES, safeName } from '../src/documents.mjs';
import { parseUserMessage } from '../src/user-markers.mjs';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const b64 = (s) => Buffer.from(s).toString('base64');
const PDF = '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n';

test('safeName keeps the original name, minus separators, quotes, brackets and a leading dot', () => {
  assert.equal(safeName('Rechnung Nr. 5 (Entwurf).pdf'), 'Rechnung Nr. 5 (Entwurf).pdf');
  assert.equal(safeName('../../etc/passwd'), 'passwd');
  assert.equal(safeName('C:\\Users\\me\\Q3 plan.xlsx'), 'Q3 plan.xlsx');
  assert.equal(safeName("Max's [draft].docx"), 'Max_s _draft_.docx');
  assert.equal(safeName('.env'), 'env');
  assert.equal(safeName('', 'application/pdf'), 'file.pdf');
  assert.equal(safeName(`${'a'.repeat(200)}.pdf`).length, 120);
  assert.ok(safeName(`${'a'.repeat(200)}.pdf`).endsWith('.pdf'));
});

test('checkFiles: size and count limits, no file by its path', () => {
  assert.equal(checkFiles(undefined), null);
  assert.equal(checkFiles([{ name: 'a.pdf', type: 'application/pdf', data: b64(PDF) }]), null);
  assert.equal(checkFiles([{ name: 'a.pdf', path: '/x/a.pdf' }]).status, 400);
  assert.equal(base64Bytes(b64('abcd')), 4);
  assert.equal(base64Bytes(b64('abcde')), 5);
  const big = 'A'.repeat(Math.ceil((MAX_FILE_BYTES + 3) / 3) * 4);
  const err = checkFiles([{ name: 'big.pdf', type: 'application/pdf', data: big }]);
  assert.equal(err.status, 413);
  assert.match(err.message, /big\.pdf is larger than 25 MB/);
  assert.equal(checkFiles(Array.from({ length: 11 }, () => ({ name: 'a', type: 'text/plain', data: 'YQ==' }))).status, 413);
  assert.equal(checkFiles('nope').status, 400);
  assert.equal(checkFiles([{ name: 'empty.txt', type: 'text/plain', data: '' }]).status, 400);
});

test('the note is the one Hermes writes, and user-markers reads it back (paths with spaces too)', () => {
  const file = '/Users/me/Library/Application Support/Agentbox UI/media/s1/files/1-ab/Rechnung Nr. 5.pdf';
  const note = documentNote('Rechnung Nr. 5.pdf', file, 'application/pdf');
  assert.equal(note, "[The user sent a document: 'Rechnung Nr. 5.pdf'. It is saved at: /Users/me/Library/Application Support/Agentbox UI/media/s1/files/1-ab/Rechnung Nr. 5.pdf. Its text is not inlined here (it's a binary format such as PDF or DOCX). To read it, extract the document's text yourself — for example with the terminal tool or the ocr-and-documents skill — before answering, instead of asking the user to paste the contents.]");
  const p = parseUserMessage(`Bitte prüfen\n\n${note}\n\n${documentNote('notes.md', '/tmp/x/notes.md', 'text/markdown')}`);
  assert.equal(p.text, 'Bitte prüfen');
  assert.deepEqual(p.files, [
    { kind: 'file', name: 'Rechnung Nr. 5.pdf', path: file },
    { kind: 'file', name: 'notes.md', path: '/tmp/x/notes.md' },
  ]);
});

test('attachDocuments stores each file in its own directory under its name and appends one note per file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-docs-'));
  try {
    const r = attachDocuments(dir, 'sess:1', 'Lies das', [
      { name: 'Q3 report.pdf', type: 'application/pdf', data: b64(PDF) },
      { name: 'Q3 report.pdf', type: 'application/pdf', data: b64('%PDF-2') },
    ]);
    assert.equal(r.stored.length, 2);
    assert.notEqual(r.stored[0].path, r.stored[1].path);
    for (const s of r.stored) {
      assert.equal(path.basename(s.path), 'Q3 report.pdf');
      assert.ok(s.path.startsWith(path.join(dir, 'sess_1', 'files') + path.sep));
    }
    assert.equal(fs.readFileSync(r.stored[0].path, 'utf8'), PDF);
    assert.equal(parseUserMessage(r.text).text, 'Lies das');
    assert.deepEqual(parseUserMessage(r.text).files.map((f) => f.path), r.stored.map((s) => s.path));
    // Stored files (a draft) are taken as they are, but only from below the media dir.
    const again = attachDocuments(dir, 'sess:2', '', [{ name: 'x', type: 'application/pdf', path: r.stored[0].path }, { name: 'y', path: '/etc/hosts' }]);
    assert.deepEqual(again.stored.map((s) => s.path), [r.stored[0].path]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- through the server ----------

const TOKEN = 'test-token-docs';
const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
let srv;
let gw;

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes')); },
  });
  gw = await started;
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    const h = await (await fetch(`${srv.base}/api/health`, { headers: auth })).json();
    if (h.gateway) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`gateway did not connect:\n${srv.log()}`);
});
test.after(async () => { await gw?.close(); await srv?.stop(); });

const api = (url, init = {}) => fetch(`${srv.base}${url}`, { ...init, headers: auth, ...(init.json ? { method: 'POST', body: JSON.stringify(init.json) } : {}) });
async function until(fn, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out:\n${srv.log()}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}

test('a new chat with a PDF: Hermes gets the note with the path, the thread shows a card that previews', async () => {
  const res = await api('/api/sessions', { json: { text: 'Fass das PDF zusammen', images: [], audio: null, files: [{ name: 'Q3 report.pdf', type: 'application/pdf', data: b64(PDF) }] } });
  assert.equal(res.status, 200);
  const { session } = await res.json();
  const sub = await until(() => gw.submitted().find((s) => s.session_id === session.id));
  // What Hermes got: the text, then its own document note with the absolute path of the stored file.
  assert.match(sub.text, /^Fass das PDF zusammen\n\n\[The user sent a document: 'Q3 report\.pdf'\. It is saved at: (\/\S.*?Q3 report\.pdf)\. Its text is not inlined here/);
  const file = sub.text.match(/It is saved at: (.*?Q3 report\.pdf)\./)[1];
  assert.ok(path.isAbsolute(file));
  assert.ok(file.startsWith(path.join(srv.dataDir, 'media') + path.sep));
  assert.equal(fs.readFileSync(file, 'utf8'), PDF);
  assert.equal(sub.attachments, undefined); // no image upload for a document

  // The thread: the user's text once, the document as a file card with preview.
  const thread = await until(async () => {
    const t = await (await api(`/api/sessions/${encodeURIComponent(session.id)}`)).json();
    return t.messages?.some((m) => m.role === 'user' && !m.outbox) ? t : null;
  });
  const msg = thread.messages.find((m) => m.role === 'user');
  assert.equal(msg.text, 'Fass das PDF zusammen');
  assert.equal(msg.attachments.length, 1);
  const card = msg.attachments[0];
  assert.equal(card.kind, 'file');
  assert.equal(card.name, 'Q3 report.pdf');
  assert.equal(card.file.mime, 'application/pdf');
  assert.equal(card.file.preview, true);
  assert.equal(card.file.size, PDF.length);
  // The preview serves it inline, the download as an attachment.
  const inline = await api(card.file.url);
  assert.equal(inline.status, 200);
  assert.equal(inline.headers.get('content-type'), 'application/pdf');
  assert.equal(await inline.text(), PDF);
  const dl = await api(`${card.file.url}&download=1`);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-disposition'), /filename\*=UTF-8''Q3%20report\.pdf/);
});

test('an existing chat: images keep their upload, documents go as notes, both in one turn', async () => {
  const { session } = await (await api('/api/sessions', { json: { text: 'Start', images: [], audio: null } })).json();
  await until(() => gw.submitted().find((s) => s.session_id === session.id));
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const res = await api(`/api/sessions/${encodeURIComponent(session.id)}/messages`, { json: {
    text: '', images: [{ name: 'shot.png', type: 'image/png', data: png }], audio: null,
    files: [{ name: 'data.csv', type: 'text/csv', data: b64('a,b\n1,2\n') }, { name: 'archive.zip', type: 'application/zip', data: b64('PK\u0005\u0006') }],
  } });
  assert.equal(res.status, 200);
  const sub = gw.submitted().filter((s) => s.session_id === session.id).at(-1);
  assert.equal(sub.attachments.length, 1); // the image, through Hermes' image upload
  const files = parseUserMessage(sub.text).files;
  assert.deepEqual(files.map((f) => f.name), ['data.csv', 'archive.zip']);
  assert.match(sub.text, /'data\.csv'\. It is saved at: .*data\.csv\. Its content is not inlined here/);
  const thread = await until(async () => {
    const t = await (await api(`/api/sessions/${encodeURIComponent(session.id)}`)).json();
    const m = t.messages.filter((x) => x.role === 'user' && !x.outbox);
    return m.length === 2 ? m[1] : null;
  });
  assert.equal(thread.text, '');
  assert.deepEqual(thread.attachments.map((a) => a.kind), ['file', 'file', 'image']);
  assert.equal(thread.attachments[0].file.preview, true); // csv: text preview
  assert.equal(thread.attachments[1].file.preview, false); // zip: download only
});

test('the Chat tab and a draft carry documents too; limits answer 413', async () => {
  const q = await api('/api/quick', { json: { text: '', images: [], audio: null, files: [{ name: 'brief.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: b64('PK docx') }] } });
  assert.equal(q.status, 200);
  const { item } = await q.json();
  assert.equal(parseUserMessage(gw.submitted().find((s) => s.session_id === item.id).text).files[0].name, 'brief.docx');

  // Draft: stored at once, sent with the note when it starts.
  const d = await api('/api/sessions', { json: { draft: true, title: 'Später', text: 'Prüfen', images: [], audio: null, files: [{ name: 'plan.pdf', type: 'application/pdf', data: b64(PDF) }] } });
  const draft = (await d.json()).session;
  const shown = await (await api(`/api/sessions/${encodeURIComponent(draft.id)}`)).json();
  assert.deepEqual(shown.messages[0].attachments, [{ kind: 'file', name: 'plan.pdf' }]);
  const started = await (await api(`/api/sessions/${encodeURIComponent(draft.id)}/column`, { json: { column: 'doing' } })).json();
  const sub = await until(() => gw.submitted().find((s) => s.session_id === started.session.id));
  const [f] = parseUserMessage(sub.text).files;
  assert.equal(f.name, 'plan.pdf');
  assert.equal(fs.readFileSync(f.path, 'utf8'), PDF);

  const big = 'A'.repeat(Math.ceil((MAX_FILE_BYTES + 3) / 3) * 4);
  const tooBig = await api('/api/quick', { json: { text: 'x', images: [], audio: null, files: [{ name: 'huge.pdf', type: 'application/pdf', data: big }] } });
  assert.equal(tooBig.status, 413);
  assert.match((await tooBig.json()).error, /huge\.pdf is larger than 25 MB/);
});
