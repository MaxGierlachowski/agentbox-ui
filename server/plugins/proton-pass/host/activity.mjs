// The local activity log (ADR 0058): who used the vault for what. Time, client (profile or coding agent), action,
// the item's title and vault, the reason the agent gave, the page's origin for a fill, and whether it worked.
// Never a value: the entry is built from a fixed set of fields, each a short string.

import fs from 'node:fs';
import path from 'node:path';

const MAX = 500;
const str = (v, n) => (v == null ? undefined : String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n));

export class Activity {
  constructor(file, { now = Date.now } = {}) {
    this.file = file;
    this.now = now;
    this.list = (() => { try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(d) ? d : []; } catch { return []; } })();
  }

  /** @param {{ client, action, item?, vault?, reason?, origin?, command?, ok, error? }} e  command: the program a command with secrets ran */
  add(e) {
    const entry = Object.fromEntries(Object.entries({
      at: this.now(), client: str(e.client, 80) || 'unknown', action: str(e.action, 40), item: str(e.item, 120), vault: str(e.vault, 80),
      reason: str(e.reason, 300), origin: str(e.origin, 200), command: str(e.command, 100), ok: !!e.ok, error: str(e.error, 200),
    }).filter(([, v]) => v !== undefined && v !== ''));
    this.list.push(entry);
    if (this.list.length > MAX) this.list.splice(0, this.list.length - MAX);
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(this.list)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    return entry;
  }

  recent(n = 50) { return this.list.slice(-n).reverse(); }
}
