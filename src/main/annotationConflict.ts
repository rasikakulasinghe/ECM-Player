import type { SaveAnnotatedOptions } from '@shared/types'
import { parseAnnotationView } from '@shared/annotationView'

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
  if (!raw || typeof raw !== 'object') return { expectedUpdatedAt: null, asNewCopy: false, view: null }
  const o = raw as Record<string, unknown>
  return {
    expectedUpdatedAt: typeof o.expectedUpdatedAt === 'string' ? o.expectedUpdatedAt : null,
    asNewCopy: o.asNewCopy === true,
    view: parseAnnotationView(o.view)
  }
}

/** Which path `library:saveAnnotatedFrame` takes (V-2). */
export type AnnotatedSavePlan = 'refuse-loading' | 'refuse-stale' | 'copy-of-annotated' | 'overwrite' | 'new-picture' | 'video'

/**
 * The branch of `library:saveAnnotatedFrame` for this save, decided before anything is written:
 * - a picture that already has an annotation: refused when composited onto the burned-in file or on a stale version;
 *   else "Save as new picture" (`copy-of-annotated`) or an in-place `overwrite`;
 * - a picture without one: a `new-picture` from the untouched original (never overwriting it);
 * - a video: a `video` frame saved as a new picture with its own hidden base.
 */
export function planAnnotatedSave(input: {
  kind: string
  stored: { updatedAt: string } | null
  compositedFromBase: boolean
  options: { expectedUpdatedAt: string | null; asNewCopy: boolean }
}): AnnotatedSavePlan {
  if (input.kind === 'image' && input.stored) {
    const conflict = annotationSaveConflict(input.stored, input.compositedFromBase, input.options.expectedUpdatedAt, input.options.asNewCopy)
    if (conflict === 'loading') return 'refuse-loading'
    if (conflict === 'stale') return 'refuse-stale'
    return input.options.asNewCopy ? 'copy-of-annotated' : 'overwrite'
  }
  return input.kind === 'image' ? 'new-picture' : 'video'
}

/**
 * The picture a new annotated one keeps as its clean base (NT21): the stored base of a picture that already has
 * drawings, never its own file, which has them burned in.
 */
export function newPictureBase(picturePath: string, stored: { basePath: string } | null): string {
  return stored ? stored.basePath : picturePath
}
