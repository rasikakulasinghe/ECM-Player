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

/** What a save wrote, by shape id and serialized content (see `snapshotSaved`). */
export type SavedSnapshot = ReadonlyMap<string, string>

/** Records the shapes a save wrote (a save as a new picture leaves them on screen over the original). */
export function snapshotSaved(shapes: readonly Shape[]): SavedSnapshot {
  return new Map(shapes.map((s) => [s.id, JSON.stringify(s)]))
}

/**
 * Shapes that still need saving: not in the last save, or changed since. Used for the "unsaved drawings"
 * prompt after a save that does not replace the picture on screen, such as one made on a video (A-62).
 */
export function shapesNotInSnapshot(snapshot: SavedSnapshot | null, shapes: readonly Shape[]): Shape[] {
  if (!snapshot || snapshot.size === 0) return [...shapes]
  return shapes.filter((s) => snapshot.get(s.id) !== JSON.stringify(s))
}

/**
 * The shapes a picture shows once its saved drawings are loaded: the saved ones first, then what was
 * drawn before the load finished (V-4). A shape already present keeps its place, and ids never repeat.
 */
export function mergeSavedShapes(saved: readonly Shape[], prev: readonly Shape[]): Shape[] {
  const prevIds = new Set(prev.map((s) => s.id))
  const seen = new Set<string>()
  const fresh: Shape[] = []
  for (const s of saved) {
    if (prevIds.has(s.id) || seen.has(s.id)) continue
    seen.add(s.id)
    fresh.push(s)
  }
  return [...fresh, ...prev]
}

/**
 * The right compare side's unsaved drawings, as the Discard prompt counts them (T39): shapes that are not part
 * of the saved annotation and not in `saved` as they are now (N86: moved or reworded since counts), changed or
 * removed saved shapes, plus a label being typed (new with text, or an edit that changes or empties it).
 */
export function unsavedDrawingCount(
  shapes: readonly Shape[],
  saved: SavedSnapshot | null,
  savedById: ReadonlyMap<string, Shape>,
  draft: { value: string; editing?: { text: string } | null } | null
): number {
  const fresh = shapesNotInSnapshot(saved, shapes.filter((sh) => !savedById.has(sh.id))).length
  const pendingLabel = draft && (draft.editing ? draft.value.trim() !== draft.editing.text : !!draft.value.trim()) ? 1 : 0
  return fresh + countPendingSavedEdits(savedById, shapes) + pendingLabel
}
