import { ANNOTATION_STALE_PREFIX } from '@shared/types'

/** Electron wraps main-process errors as "Error invoking remote method 'x': TypeError: msg" -- keep just "msg". */
export function cleanIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  return raw.replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error(?: \[\w+\])?:\s*)?/, '').trim()
}

/** An in-place annotation save refused because the picture was saved elsewhere meanwhile (`library:saveAnnotatedFrame`). */
export function isStaleAnnotationError(err: unknown): boolean {
  return cleanIpcError(err).startsWith(ANNOTATION_STALE_PREFIX)
}

/**
 * `error`, unless it names a path or `folder`'s own name, either of which can hold a patient's name.
 * For use while that name is not yet known and so cannot be masked.
 */
export function errorWithoutPaths(error: string, folder: string | null): string {
  const name = folder?.split(/[\\/]/).filter(Boolean).pop()
  // A path has a backslash, a drive letter or a slash between names -- not the slashes of a date (F60).
  const looksLikePath = /\\|[A-Za-z]:\/|(?:^|[^\d\s])\/|\/(?:[^\d\s]|$)/.test(error)
  const naming = looksLikePath || (!!name && error.toLowerCase().includes(name.toLowerCase()))
  return naming ? 'The package could not be checked. Turn off Hide patient names to see why.' : error
}
