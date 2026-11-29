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
