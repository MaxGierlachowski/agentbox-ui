// Projects and labels in the app (ADR 0038): the board filter as a hook, and the label palette as theme classes.
import { useMemo } from 'react'
import type { LabelColor } from '@shared/types'
import type { BoardFilter } from './board'
import { useMe, useSeveralPeople } from './me'
import { useStore } from './store'

export { foldersText, shortPath } from './short-path'

/** The board's project and label filter, stable while neither changes (a dependency of the board's memo). */
export function useBoardFilter(): BoardFilter {
  const project = useStore((s) => s.project)
  const labels = useStore((s) => s.labelFilter)
  const chosen = useStore((s) => s.personFilter)
  const me = useMe()
  // Alone on the box there is no way to see or change this filter, so it does not count.
  const person = !useSeveralPeople() ? null : chosen === 'me' ? me!.id : chosen
  return useMemo(() => ({ project, labels, person }), [project, labels, person])
}

// Whole class names, so Tailwind finds them: the dot, and the chip's tint (theme tokens --label-<color>, global.css).
export const LABEL_DOT: Record<LabelColor, string> = {
  gray: 'bg-label-gray', red: 'bg-label-red', orange: 'bg-label-orange', amber: 'bg-label-amber', green: 'bg-label-green',
  teal: 'bg-label-teal', blue: 'bg-label-blue', violet: 'bg-label-violet', pink: 'bg-label-pink',
}
export const LABEL_TINT: Record<LabelColor, string> = {
  gray: 'bg-label-gray/15', red: 'bg-label-red/15', orange: 'bg-label-orange/15', amber: 'bg-label-amber/15', green: 'bg-label-green/15',
  teal: 'bg-label-teal/15', blue: 'bg-label-blue/15', violet: 'bg-label-violet/15', pink: 'bg-label-pink/15',
}
export const LABEL_COLOR_NAME: Record<LabelColor, string> = {
  gray: 'Grau', red: 'Rot', orange: 'Orange', amber: 'Gelb', green: 'Grün', teal: 'Türkis', blue: 'Blau', violet: 'Violett', pink: 'Pink',
}

/** The labels of a project (the board's, unless one is named), oldest first; stable while places and project stay. */
export function useProjectLabels(of?: string) {
  const places = useStore((s) => s.places)
  const board = useStore((s) => s.project)
  const project = of ?? board
  return useMemo(() => (places?.labels || []).filter((l) => l.project === project), [places, project])
}
