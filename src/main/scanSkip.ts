/**
 * The path a thumbnail repair may store, or null. A different file name (the cache key) means the file
 * changed on disk: storing it would make rescans skip the probe and keep the old duration and codec.
 */
export function repairedPathToStore(stored: string, rebuilt: string): string | null {
  const name = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  return stored !== rebuilt && name(stored) === name(rebuilt) ? rebuilt : null
}

/**
 * What a thumbnail repair does with the row (F11): nothing when the thumbnail was rebuilt where it was
 * stored, store a moved cache path, or -- when the file changed on disk -- clear the thumbnail so the
 * next scan re-probes it (instead of rebuilding and throwing it away at every start).
 */
export function thumbRepairAction(stored: string, rebuilt: string): { kind: 'rebuilt-in-place' } | { kind: 'store'; path: string } | { kind: 'reprobe' } {
  if (stored === rebuilt) return { kind: 'rebuilt-in-place' }
  const path = repairedPathToStore(stored, rebuilt)
  return path ? { kind: 'store', path } : { kind: 'reprobe' }
}

/**
 * Whether a rescan can leave a known file alone (CR-47): its row's thumbnail is the one cached for
 * the file as it is now (the cache name covers path, size and modified time) and is still there.
 */
export function unchangedSinceScanned(
  row: { thumbPath: string | null } | null,
  thumbPathNow: () => string,
  exists: (path: string) => boolean
): boolean {
  return !!row?.thumbPath && row.thumbPath === thumbPathNow() && exists(row.thumbPath)
}
