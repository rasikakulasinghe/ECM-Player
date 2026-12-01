import { ANNOTATION_STALE_PREFIX } from '@shared/types'

/** Electron wraps main-process errors as "Error invoking remote method 'x': Error: msg" -- keep just "msg". */
export function cleanIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  return raw.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, '').trim()
}

/** An in-place annotation save refused because the picture was saved elsewhere meanwhile (`library:saveAnnotatedFrame`). */
export function isStaleAnnotationError(err: unknown): boolean {
  return cleanIpcError(err).startsWith(ANNOTATION_STALE_PREFIX)
}
