// Electron-free core of `refreshThumbnail` (BUG-REVIEW V-3), so its order and its never-NULL rule can be tested.

export interface ThumbRefreshDeps {
  /** Where the current cache key keeps the thumbnail. */
  cachedPath: string
  exists: (path: string) => boolean
  rename: (from: string, to: string) => void
  remove: (path: string) => void
  /** Makes the thumbnail again; null when it could not. */
  regenerate: () => Promise<string | null>
  /** Points the recording row at the new thumbnail. */
  setThumb: (path: string) => void
}

/**
 * Moves the stale cached thumbnail aside first (size and mtime can come out unchanged after an in-place save),
 * then makes a new one. When that fails the old one is put back, so the list never shows a broken picture (N26).
 * The row's `thumb_path` is only ever set to a real path, never to NULL.
 */
export async function refreshThumbnailWith(deps: ThumbRefreshDeps): Promise<void> {
  const aside = `${deps.cachedPath}.old`
  let movedAside = false
  try {
    if (deps.exists(deps.cachedPath)) {
      deps.rename(deps.cachedPath, aside)
      movedAside = true
    }
  } catch {
    // A locked cache file must not stop the regeneration attempt.
  }
  let thumbPath: string | null = null
  try {
    thumbPath = await deps.regenerate()
  } finally {
    if (movedAside) {
      try {
        if (thumbPath) deps.remove(aside)
        else deps.rename(aside, deps.cachedPath)
      } catch {
        // Only the cache: a leftover is harmless, and a lost thumbnail is made again at the next scan.
      }
    }
  }
  if (thumbPath) deps.setThumb(thumbPath)
}
