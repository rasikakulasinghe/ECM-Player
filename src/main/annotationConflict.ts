import type { SaveAnnotatedOptions } from '@shared/types'

/**
 * Pure decision for an in-place re-save of an annotated picture (`library:saveAnnotatedFrame`).
 * `stored` is the picture's annotation row as it is now (null: no row, so not an in-place save).
 *
 * - 'loading': the renderer composited onto the burned-in file (it hadn't loaded the annotation),
 *   so writing would double-burn the saved shapes.
 * - 'stale': the row moved on since the renderer loaded the version it composited from (e.g. the
 *   other compare side saved meanwhile) -- overwriting would silently drop those drawings.
 *   Never for `asNewCopy`, which overwrites nothing.
 * - null: safe to go ahead.
 */
export type AnnotationSaveConflict = 'loading' | 'stale' | null

export function annotationSaveConflict(
  stored: { updatedAt: string } | null,
  compositedFromBase: boolean,
  expectedUpdatedAt: string | null,
  asNewCopy = false
): AnnotationSaveConflict {
  if (!stored) return null
  if (!compositedFromBase) return 'loading'
  if (asNewCopy) return null
  // No token means the renderer can't say which version it started from: never overwrite blind.
  if (expectedUpdatedAt === null || expectedUpdatedAt !== stored.updatedAt) return 'stale'
  return null
}

/** `library:saveAnnotatedFrame`'s options argument, defensively (it crosses the IPC boundary). */
export function parseSaveAnnotatedOptions(raw: unknown): Required<SaveAnnotatedOptions> {
  if (!raw || typeof raw !== 'object') return { expectedUpdatedAt: null, asNewCopy: false }
  const o = raw as Record<string, unknown>
  return {
    expectedUpdatedAt: typeof o.expectedUpdatedAt === 'string' ? o.expectedUpdatedAt : null,
    asNewCopy: o.asNewCopy === true
  }
}
