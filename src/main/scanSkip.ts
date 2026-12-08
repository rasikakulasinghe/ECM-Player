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
