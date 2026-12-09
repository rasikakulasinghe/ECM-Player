/**
 * Remembers keys whose work failed, for a while, so a file that makes ffmpeg hang or fail costs its
 * timeout once rather than on every rescan or folder visit. Keys carry the file's size and mtime
 * (`cacheKeyFor`), so an edited file is tried again.
 */
export interface FailureMemo {
  has(key: string): boolean
  add(key: string): void
}

export function createFailureMemo(ttlMs = 10 * 60_000, now: () => number = Date.now): FailureMemo {
  const failedAt = new Map<string, number>()
  return {
    has(key) {
      const at = failedAt.get(key)
      if (at === undefined) return false
      if (now() - at >= ttlMs) {
        failedAt.delete(key)
        return false
      }
      return true
    },
    add(key) {
      failedAt.set(key, now())
    }
  }
}
