import type { Shape } from '@shared/types'

/**
 * How many saved (burned-in) shapes have since been erased, cleared, moved or
 * edited -- changes that only reach the annotated file on the next Ctrl+S.
 * Compared by id and serialized content; brand-new shapes are not counted.
 * Assumes a shape keeps its key order when edited (edits spread the saved
 * object: `{ ...before, text }`), so equal content serializes identically.
 */
export function countPendingSavedEdits(savedById: ReadonlyMap<string, Shape>, shapes: readonly Shape[]): number {
  if (savedById.size === 0) return 0
  const current = new Map(shapes.map((s) => [s.id, s]))
  let n = 0
  for (const [id, saved] of savedById) {
    const cur = current.get(id)
    if (!cur || JSON.stringify(cur) !== JSON.stringify(saved)) n++
  }
  return n
}

/** The shapes burned into an annotated file, by id (`shapesJson` from its annotation); corrupt JSON counts as none. */
export function parseSavedShapes(shapesJson: string | null | undefined): Map<string, Shape> {
  const byId = new Map<string, Shape>()
  if (!shapesJson) return byId
  try {
    const parsed: unknown = JSON.parse(shapesJson)
    if (Array.isArray(parsed)) {
      for (const s of parsed as Shape[]) if (s && typeof s.id === 'string') byId.set(s.id, s)
    }
  } catch {
    // Corrupt shapesJson -- treat as nothing burned in.
  }
  return byId
}
