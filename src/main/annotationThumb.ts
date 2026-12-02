// Electron-free core of `refreshThumbnail` (BUG-REVIEW V-3), so its order and its never-NULL rule can be tested.

export interface ThumbRefreshDeps {
  /** Where the current cache key keeps the thumbnail. */
  cachedPath: string
  exists: (path: string) => boolean
  remove: (path: string) => void
  /** Makes the thumbnail again; null when it could not. */
  regenerate: () => Promise<string | null>
  /** Points the recording row at the new thumbnail. */
  setThumb: (path: string) => void
}

/**
 * Deletes the stale cached thumbnail first (size and mtime can come out unchanged after an in-place save),
 * then makes a new one. The row's `thumb_path` is only ever set to a real path, never to NULL.
 */
export async function refreshThumbnailWith(deps: ThumbRefreshDeps): Promise<void> {
  try {
    if (deps.exists(deps.cachedPath)) deps.remove(deps.cachedPath)
  } catch {
    // A locked cache file must not stop the regeneration attempt.
  }
  const thumbPath = await deps.regenerate()
  if (thumbPath) deps.setThumb(thumbPath)
}
