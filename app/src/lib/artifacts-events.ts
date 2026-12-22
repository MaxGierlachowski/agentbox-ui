// The `artifacts` live event (ADR 0044: the index found, changed or dropped artifacts of these chats), between the
// store's event stream and the artifact views, without an import cycle between the two.
import type { ArtifactIndexState } from '@shared/types'

export type ArtifactsEvent = { ids: string[]; index?: ArtifactIndexState }
const listeners = new Set<(d: ArtifactsEvent) => void>()
export const onArtifactsEvent = (fn: (d: ArtifactsEvent) => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const emitArtifactsEvent = (d: ArtifactsEvent) => listeners.forEach((l) => l(d))
