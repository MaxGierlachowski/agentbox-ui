// List prices of models for Settings → Usage: once a day from models.dev, else from OpenRouter, else the last ones
// that worked (<data-dir>/prices.json). The requests say nothing about this backend or its owner.
import fs from 'node:fs';
import path from 'node:path';

const DAY = 86400e3;
const RETRY = 3600e3;
const TIMEOUT_MS = 20_000;
// The makers themselves come first: resellers list the same models at other prices.
const MAKERS = ['anthropic', 'openai', 'google', 'xai', 'deepseek', 'mistral'];

/** "anthropic/claude-opus-5.6" and "claude-opus-5-6-20261220" are the same model. */
export const priceKey = (id) => String(id).toLowerCase().replace(/^.*\//, '').replace(/\./g, '-').replace(/-\d{8}$/, '');

const number = (v) => (v !== null && v !== '' && Number(v) >= 0 ? Number(v) : undefined);
/** Dollars per million tokens; without cache prices a cached token counts like any other input. */
function price(input, output, cacheRead, cacheWrite) {
  const [i, o] = [number(input), number(output)];
  return i === undefined || o === undefined ? null : { input: i, output: o, cacheRead: number(cacheRead) ?? i, cacheWrite: number(cacheWrite) ?? i };
}

function add(models, id, p) {
  const key = priceKey(id);
  if (p && !(key in models)) models[key] = p;
}

export function fromModelsDev(data) {
  const models = {};
  for (const maker of [...MAKERS, 'openrouter']) {
    for (const [id, m] of Object.entries(data?.[maker]?.models || {})) add(models, id, price(m.cost?.input, m.cost?.output, m.cost?.cache_read, m.cost?.cache_write));
  }
  return models;
}

export function fromOpenRouter(data) {
  const models = {};
  const million = (v) => (number(v) === undefined ? undefined : Number(v) * 1e6);
  for (const { id, pricing: p } of data?.data || []) add(models, id, price(million(p?.prompt), million(p?.completion), million(p?.input_cache_read), million(p?.input_cache_write)));
  return models;
}

const SOURCES = [
  { name: 'models.dev', url: 'https://models.dev/api.json', read: fromModelsDev },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1/models', read: fromOpenRouter },
];

export class Prices {
  constructor(dir, { fetch = globalThis.fetch, now = Date.now, log = console.warn } = {}) {
    this.file = path.join(dir, 'prices.json');
    Object.assign(this, { fetch, now, log });
    this.triedAt = -Infinity;
    this.data = null;
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* none yet */ }
  }

  /** Loads new prices when the ones here are a day old; after a failure again in an hour. */
  async refresh() {
    const now = this.now();
    if (now - (this.data?.at ?? 0) < DAY || now - this.triedAt < RETRY) return;
    this.triedAt = now;
    for (const { name, url, read } of SOURCES) {
      try {
        const res = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const models = read(await res.json());
        if (!Object.keys(models).length) throw new Error('no prices in the answer');
        this.data = { at: now, source: name, models };
        fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data));
        fs.renameSync(`${this.file}.tmp`, this.file);
        return;
      } catch (err) { this.log(`prices: ${name}: ${err.message}`); }
    }
  }

  /** What a session's tokens cost at list price in dollars, or null for a model without a known price. */
  costOf(row) {
    const p = row.model && this.data?.models[priceKey(row.model)];
    if (!p) return null;
    return ((row.input_tokens || 0) * p.input + (row.output_tokens || 0) * p.output + (row.cache_read_tokens || 0) * p.cacheRead + (row.cache_write_tokens || 0) * p.cacheWrite) / 1e6;
  }

  view() { return this.data && { at: this.data.at, source: this.data.source }; }
}
