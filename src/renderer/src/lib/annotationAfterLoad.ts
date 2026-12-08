import type { Annotation } from '@shared/types'

/**
 * What to show after reading `recordingId`'s annotation. `undefined` means leave the current one: a failed
 * re-read must not wipe what is already known for this recording (E-81).
 */
export function annotationAfterLoad(
  known: Annotation | null,
  recordingId: number,
  read: { ok: true; annotation: Annotation | null } | { ok: false }
): Annotation | null | undefined {
  if (read.ok) return read.annotation
  return known && known.recordingId === recordingId ? undefined : null
}
