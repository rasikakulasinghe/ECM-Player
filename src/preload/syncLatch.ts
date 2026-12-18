/**
 * Keeps the latest value pushed, so one that arrives before anyone listens isn't lost. Used by the
 * projector preload alone (sandboxed: it must stay in that preload's own bundle).
 */
/** Calls `cb`; one that throws must not stop the other subscribers (F47). */
function callSafely<T>(cb: (value: T) => void, value: T): void {
  try {
    cb(value)
  } catch (err) {
    console.error(err)
  }
}

export function createLatch<T>() {
  let latest: { value: T } | null = null
  const subscribers = new Set<(value: T) => void>()
  return {
    push(value: T): void {
      latest = { value }
      for (const cb of subscribers) callSafely(cb, value)
    },
    /** Calls `cb` with the latest value at once, then with each later one. Returns an unsubscribe function. */
    subscribe(cb: (value: T) => void): () => void {
      subscribers.add(cb)
      if (latest) callSafely(cb, latest.value)
      return () => {
        subscribers.delete(cb)
      }
    }
  }
}
