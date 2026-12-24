/**
 * Loads that can overlap and finish out of order: an overtaken one, also one that failed (N118), leaves the
 * screen to the newer one and settles as that does.
 */
export function createNewestLoad<T>(deps: { read: () => Promise<T>; apply: (value: T) => void; failed: () => void }): () => Promise<void> {
  let newest: Promise<void> = Promise.resolve()
  let count = 0
  return () => {
    const mine = ++count
    newest = (async () => {
      let value: T
      try {
        value = await deps.read()
      } catch (err) {
        if (mine !== count) return newest
        deps.failed()
        throw err
      }
      if (mine !== count) return newest
      deps.apply(value)
    })()
    return newest
  }
}
