// What the assistant cost this month, and the notice once it reaches the owner's amount (Settings → Usage).
// Hermes keeps one running cost per session, without days, so this meter adds up how much the profiles' totals
// grew between two looks. State: <data-dir>/spend.json. It only tells, it never stops anything.
import fs from 'node:fs';
import path from 'node:path';
import { readCost } from './usage.mjs';

const MAX_LIMIT = 100_000;
const monthOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export class SpendMeter {
  /** `profiles()`: `{ name, home }[]`; `onLimit({ usd, limit })` runs once a month. */
  constructor(dir, { profiles, onLimit = () => {}, now = () => new Date() }) {
    this.file = path.join(dir, 'spend.json');
    Object.assign(this, { profiles, onLimit, now });
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first start */ }
    this.data = { month: monthOf(now()), usd: 0, since: now().getTime(), limit: null, noticed: false, seen: {}, ...saved };
  }

  look() {
    const d = this.data;
    const month = monthOf(this.now());
    let grown = 0;
    for (const { name, home } of this.profiles()) {
      const total = readCost(home);
      if (total === null) continue; // busy or gone: next time
      // New here: what it cost before does not belong to this month. Less than before: chats were deleted.
      grown += Math.max(0, total - (d.seen[name] ?? total));
      d.seen[name] = total;
    }
    if (d.month !== month) Object.assign(d, { month, usd: 0, since: this.now().getTime(), noticed: false });
    d.usd += grown;
    if (d.limit !== null && d.usd >= d.limit && !d.noticed) {
      d.noticed = true;
      this.onLimit({ usd: d.usd, limit: d.limit });
    }
    this.save();
    return this.view();
  }

  view() {
    const { usd, since, limit } = this.data;
    return { usd, since, limit };
  }

  /** The amount in dollars per month, or null for no notice. */
  setLimit(limit) {
    if (limit !== null && !(typeof limit === 'number' && limit > 0 && limit <= MAX_LIMIT)) throw Object.assign(new Error(`limit must be a number up to ${MAX_LIMIT} or null`), { status: 400 });
    Object.assign(this.data, { limit, noticed: false });
    return this.look();
  }

  save() {
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }
}
