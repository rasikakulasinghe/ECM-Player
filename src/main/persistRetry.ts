// Electron-free so it can be unit-tested with fake timers. `db.ts` wires it to the real database.

export interface PersistRetryDeps {
  /** True while memory holds changes the disk file does not. */
  isDirty: () => boolean
  /** Tries the save again; throws when it fails. */
  flush: () => void
  /** Called with true once when saving starts to fail, and with false once everything is on disk again. */
  onFailingChange: (failing: boolean) => void
}

export interface PersistRetry {
  /** A save just failed. */
  failed: () => void
  isFailing: () => boolean
}

export const PERSIST_RETRY_MS = 10_000

/**
 * N3: keeps trying to save a change that is in memory but not on disk, until it is saved. Any number of
 * failures in a row are one episode, reported once. A later change that does reach the disk writes
 * everything out, so the next tick then finds nothing left to do.
 */
export function createPersistRetry(deps: PersistRetryDeps, intervalMs = PERSIST_RETRY_MS): PersistRetry {
  let failing = false
  let timer: ReturnType<typeof setTimeout> | null = null

  function schedule(): void {
    if (timer === null) timer = setTimeout(tick, intervalMs)
  }
  function tick(): void {
    timer = null
    if (deps.isDirty()) {
      try {
        deps.flush()
      } catch {
        schedule()
        return
      }
    }
    failing = false
    deps.onFailingChange(false)
  }

  return {
    failed() {
      schedule()
      if (failing) return
      failing = true
      deps.onFailingChange(true)
    },
    isFailing: () => failing
  }
}
