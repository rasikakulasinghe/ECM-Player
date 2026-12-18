/**
 * Remembers keys whose work failed, for a while, so a file that makes ffmpeg hang or fail costs its
 * timeout once rather than on every rescan or folder visit. Keys carry the file's size and mtime
 * (`cacheKeyFor`), so an edited file is tried again.
 */
export interface FailureMemo {
  has(key: string): boolean
  add(key: string): void
  /** How many entries are held (expired ones included until the next sweep). */
  size(): number
}

export function createFailureMemo(ttlMs = 10 * 60_000, now: () => number = Date.now): FailureMemo {
  const failedAt = new Map<string, number>()
  let sweepAt = 64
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
      const t = now()
      // F18: keys of edited files never come back, so expired entries are swept here rather than piling up.
      if (failedAt.size >= sweepAt) {
        for (const [k, at] of failedAt) if (t - at >= ttlMs) failedAt.delete(k)
        sweepAt = Math.max(64, failedAt.size * 2)
      }
      failedAt.set(key, t)
    },
    size() {
      return failedAt.size
    }
  }
}
