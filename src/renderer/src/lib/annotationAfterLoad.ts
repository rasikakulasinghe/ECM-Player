import type { Annotation } from '@shared/types'

/**
 * What to show after reading `recordingId`'s annotation. `undefined` means leave the current one: a failed
 * re-read must not wipe what is already known for this recording (E-81), and a read that is no longer `wanted`
 * (overtaken by a newer one, or its recording left) changes nothing (NT34).
 */
export function annotationAfterLoad(
  known: Annotation | null,
  recordingId: number,
  read: { ok: true; annotation: Annotation | null } | { ok: false },
  wanted = true
): Annotation | null | undefined {
  if (!wanted) return undefined
  if (read.ok) return read.annotation
  return known && known.recordingId === recordingId ? undefined : null
}

/** The picture may have saved drawings nobody could read (N93): it must not pass for one that has none. */
export const DRAWINGS_UNREAD = "This picture's saved drawings could not be read."
