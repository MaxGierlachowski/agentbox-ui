// Files sent from the composer that are not images (PDF, Office, text, archives …). Hermes has no upload
// endpoint for them; its own gateways (Slack, Telegram …) store a document in a cache directory and put a
// note with the path into the user's turn, and the agent reads the file with its tools. The board does
// the same: the file goes into its media directory under its own name, the turn gets exactly that note
// (hermes-agent gateway/run.py _build_document_context_note), and src/user-markers.mjs turns the note back
// into a file card in the thread, which opens the preview (the transcript names the path: src/file-access.mjs).

import fs from 'node:fs';
import path from 'node:path';
import { MAX_FILE_BYTES, MAX_FILES } from '../../shared/types.ts';

export { MAX_FILE_BYTES, MAX_FILES };

const MB = 1024 * 1024;

/** Decoded size of base64 data without decoding it. */
export const base64Bytes = (data) => {
  const s = String(data || '');
  return Math.floor((s.length * 3) / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0);
};

/**
 * The name a file is stored and announced under: the original name without path separators, control
 * characters and the characters that end Hermes' note (quote, brackets). Never empty, never hidden.
 */
export function safeName(name, type = '') {
  let n = String(name || '').split(/[/\\]/).pop().normalize('NFC');
  n = n.replace(/[\u0000-\u001f\u007f'[\]]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  if (n.length > 120) {
    const ext = path.extname(n).slice(0, 16);
    n = `${n.slice(0, 120 - ext.length).trim()}${ext}`;
  }
  if (!n) n = `file${type === 'application/pdf' ? '.pdf' : ''}`;
  return n;
}

/** Why the files of a message are refused (an error with status 413 / 400), or null. */
export function checkFiles(files) {
  if (files == null) return null;
  if (!Array.isArray(files)) return Object.assign(new Error('files must be a list'), { status: 400 });
  if (files.length > MAX_FILES) return Object.assign(new Error(`at most ${MAX_FILES} files per message`), { status: 413 });
  for (const f of files) {
    if (!f || typeof f !== 'object') return Object.assign(new Error('invalid file'), { status: 400 });
    if (f.path) return Object.assign(new Error('a file is sent with its content, not by its path'), { status: 400 });
    if (typeof f.data !== 'string' || !f.data) return Object.assign(new Error(`file ${f.name || ''} is empty`.trim()), { status: 400 });
    if (base64Bytes(f.data) > MAX_FILE_BYTES) return Object.assign(new Error(`${safeName(f.name)} is larger than ${MAX_FILE_BYTES / MB} MB`), { status: 413 });
  }
  return null;
}

/**
 * Writes one file below `mediaDir/<session>/files/<stamp>/<name>` and returns its absolute path. A
 * directory per upload keeps the original name even when the same name comes twice.
 */
export function saveDocument(mediaDir, sessionKey, { name, type, data }) {
  const dir = path.join(mediaDir, String(sessionKey).replace(/[^\w.-]/g, '_'), 'files', `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, safeName(name, type));
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}

const TEXT_TYPE = /^text\/|^application\/(json|xml|x-yaml|yaml|csv)\b/;

/**
 * Hermes' note for a document the user sent (its wording, so the agent reads it the way it reads files
 * from Slack or Telegram). Always the "document … saved at" form: src/user-markers.mjs shows it as a card.
 */
export function documentNote(name, file, type = '') {
  if (TEXT_TYPE.test(type)) {
    return `[The user sent a document: '${name}'. It is saved at: ${file}. Its content is not inlined here. `
      + 'Read the file yourself before answering when the user\'s request involves its contents.]';
  }
  return `[The user sent a document: '${name}'. It is saved at: ${file}. `
    + 'Its text is not inlined here (it\'s a binary format such as PDF or DOCX). '
    + 'To read it, extract the document\'s text yourself — for example with the terminal tool or the '
    + 'ocr-and-documents skill — before answering, instead of asking the user to paste the contents.]';
}

/**
 * Stores the files (or takes the stored ones of a draft: `{ name, type, path }` below `mediaDir`) and
 * returns the text with one note per file after it, plus what was stored.
 * @returns {{ text: string, stored: { name: string, type: string, path: string }[] }}
 */
export function attachDocuments(mediaDir, sessionKey, text, files = []) {
  const stored = [];
  for (const f of files || []) {
    const type = String(f.type || 'application/octet-stream');
    if (f.path) {
      const p = path.resolve(String(f.path));
      if (!p.startsWith(path.resolve(mediaDir) + path.sep) || !fs.existsSync(p)) continue;
      stored.push({ name: path.basename(p), type, path: p });
      continue;
    }
    const p = saveDocument(mediaDir, sessionKey, { ...f, type });
    stored.push({ name: path.basename(p), type, path: p });
  }
  const notes = stored.map((s) => documentNote(s.name, s.path, s.type));
  return { text: [text, ...notes].filter(Boolean).join('\n\n'), stored };
}
