// What the box recommends for the owner's work, out of its catalog.
import { useCallback, useEffect, useState } from 'react'
import { boxPost, errorText, type CatalogHit, type Selection } from '@/lib/box-api'
import { useSetup } from '@/lib/box-setup'

export type Suggestion = { selection: Selection; items: CatalogHit[] }
/** The box marks what every box gets with this; the rest fits the owner's work. */
export const isBase = (item: CatalogHit) => item.reason === 'Part of every box'

/** `on`: false asks the box for nothing. */
export function useSuggestion(on = true) {
  const roles = (useSetup()?.onboarding?.roles ?? []).join()
  const [data, setData] = useState<Suggestion>()
  const [error, setError] = useState<string>()
  const reload = useCallback(() => {
    if (!on) return
    setError(undefined)
    boxPost<Suggestion>('catalog/suggest', { roles: roles ? roles.split(',') : [] }).then(setData, (e) => setError(errorText(e)))
  }, [roles, on])
  useEffect(reload, [reload])
  return { data, error, reload }
}
