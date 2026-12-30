// A small JSON file of the data dir, kept in memory and written whole, shortly after a change (save) or at once (flush).
import fs from 'node:fs';
import path from 'node:path';

export function jsonFile(file, fallback) {
  let data = fallback;
  try { data = { ...fallback, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* new, or not readable: start over */ }
  let timer = null;
  const write = () => {
    clearTimeout(timer);
    timer = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  };
  process.on('exit', () => { if (timer) write(); });
  return { data, save: () => { timer ||= setTimeout(write, 200); }, flush: write };
}
