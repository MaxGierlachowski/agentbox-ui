// The "new chat" model picker (GET /api/models, Hermes' `model.options` of this backend's profile): the
// rows it lists and the value it keeps. "default" sends no model, so the gateway's own default applies;
// every other value is one provider/model pair. Pure, so node --test covers it (test/models.test.ts).
import type { ModelChoice, ModelOptions } from '@shared/types'

export const DEFAULT_MODEL = 'default'

export const encodeChoice = (choice: ModelChoice) => JSON.stringify([choice.provider, choice.model])

/** The pair to send with the new chat, or nothing for the default (and for anything that is no pair). */
export function decodeChoice(value: string): ModelChoice | undefined {
  if (value === DEFAULT_MODEL) return undefined
  try {
    const [provider, model] = JSON.parse(value) as unknown[]
    return typeof provider === 'string' && typeof model === 'string' && provider && model ? { provider, model } : undefined
  } catch { return undefined }
}

export type PickerRow =
  | { kind: 'default'; value: string; current: string | null }
  | { kind: 'provider'; name: string }
  | { kind: 'model'; value: string; model: string; provider: string; limited: boolean; until: string | null; /** A newer version of the same model is in the list. */ older?: true }

/**
 * Default first, then the models grouped by provider (a provider heading only when there are several).
 * Rate-limited models stay in the list so it is complete, marked with the time they free up (null =
 * unknown) and not pickable.
 */
export function pickerRows(options: ModelOptions, { withDefault = true }: { withDefault?: boolean } = {}): PickerRow[] {
  // Settings → Agents sets a profile's own default, so there is no "Standard" row to fall back to.
  const rows: PickerRow[] = withDefault ? [{ kind: 'default', value: DEFAULT_MODEL, current: options.current?.model || null }] : []
  const grouped = options.providers.length > 1
  for (const p of options.providers) {
    if (grouped) rows.push({ kind: 'provider', name: p.name || p.slug })
    const old = olderModels(p.models)
    for (const model of p.models) {
      const limited = !!p.limited && model in p.limited
      rows.push({ kind: 'model', value: encodeChoice({ provider: p.slug, model }), model, provider: p.slug, limited, until: limited ? p.limited![model] ?? null : null, ...(old.has(model) ? { older: true as const } : {}) })
    }
  }
  return rows
}

/** Options worth a picker: at least one provider with models (else the dialog stays as it was). */
export const usableOptions = (options: ModelOptions | null | undefined): ModelOptions | null => (options?.providers?.length ? options : null)

/**
 * The gateway's list with the models the box gets live from each provider (AiStatus.models) first: a new model is
 * there before the gateway's own catalog knows it. A model both know, with or without a date, shows once with the
 * gateway's id.
 */
export function withLiveModels(options: ModelOptions, live?: Record<string, string[]>): ModelOptions {
  if (!live) return options
  return {
    ...options,
    providers: options.providers.map((p) => {
      const known = new Map(p.models.map((id) => [modelName(id), id]))
      return { ...p, models: [...new Set([...(live[p.slug] || []).map((id) => known.get(modelName(id)) ?? id), ...p.models])] }
    }),
  }
}

const words = (text: string) => text.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')

/** What an id says: "claude-opus-5-6" is version 5.6 of "Claude Opus". Null for ids of other makers. */
function parse(id: string): { family: string; version: string; name: string } | null {
  const claude = id.match(/^(?:anthropic\/)?claude-(?:([a-z]+)-(\d+)(?:[-.](\d{1,2}))?|(\d+)(?:[-.](\d{1,2}))?-([a-z]+))(?:-\d{8}|-latest)?$/)
  if (claude) {
    const family = `Claude ${words(claude[1] || claude[6])}`
    const version = [claude[2] || claude[4], claude[3] || claude[5]].filter(Boolean).join('.')
    return { family, version, name: `${family} ${version}` }
  }
  const gpt = id.match(/^(?:openai\/)?gpt-(\d+(?:\.\d+)?)((?:-[a-z]+)*)$/)
  if (gpt) return { family: `GPT ${words(gpt[2])}`.trim(), version: gpt[1], name: `GPT ${gpt[1]} ${words(gpt[2])}`.trim() }
  const latest = id.match(/^~?anthropic\/claude-([a-z]+)-latest$/)
  return latest ? { family: id, version: '0', name: `Claude ${words(latest[1])}` } : null
}

/** "claude-opus-5-20260101" → "Claude Opus 5", "gpt-6.2-sol" → "GPT 6.2 Sol"; other names stay as the provider writes them. */
export const modelName = (id: string) => parse(id)?.name ?? id

/** The models of a list that a newer version of the same family replaces. */
export function olderModels(ids: string[]): Set<string> {
  const newest = new Map<string, string>()
  const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0
  for (const id of ids) {
    const m = parse(id)
    if (m && (!newest.has(m.family) || newer(m.version, newest.get(m.family)!))) newest.set(m.family, m.version)
  }
  return new Set(ids.filter((id) => { const m = parse(id); return !!m && newest.get(m.family) !== m.version }))
}
