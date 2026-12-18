/**
 * Typed text saved after a pause, on blur, or when the panel closes -- not one database write per
 * keystroke (E-54) -- and never after the item is deleted (E-55). Each key holds at most one pending
 * save; running it (timer, flush or flushAll) removes it first, so it runs once.
 */
export interface DebouncedSaver<K> {
  /** Replaces the key's pending save with `save`, run after the pause. */
  schedule(key: K, save: () => void): void
  /** Runs the key's pending save now (blur). */
  flush(key: K): void
  /** Drops the key's pending save (the item is being deleted). */
  cancel(key: K): void
  /** Runs every pending save now (the panel closes). */
  flushAll(): void
}

export function createDebouncedSaver<K>(delayMs: number): DebouncedSaver<K> {
  const pending = new Map<K, { timer: ReturnType<typeof setTimeout>; save: () => void }>()
  function take(key: K): (() => void) | undefined {
    const entry = pending.get(key)
    if (!entry) return undefined
    clearTimeout(entry.timer)
    pending.delete(key)
    return entry.save
  }
  return {
    schedule(key, save) {
      take(key)
      pending.set(key, { save, timer: setTimeout(() => take(key)?.(), delayMs) })
    },
    flush(key) {
      take(key)?.()
    },
    cancel(key) {
      take(key)
    },
    flushAll() {
      for (const key of [...pending.keys()]) take(key)?.()
    }
  }
}
