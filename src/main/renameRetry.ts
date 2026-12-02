import { renameSync } from 'node:fs'

/** Windows reports these while an antivirus scan or the indexer briefly holds a file or folder. */
const TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES'])

function blockingSleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * `renameSync` that retries a few times on transient Windows locks (EPERM/EBUSY/EACCES),
 * so a finished conversion or cache file is not thrown away because a scanner was looking at it.
 * Any other error, or the last failed try, is rethrown.
 */
export function renameWithRetry(
  from: string,
  to: string,
  rename: (from: string, to: string) => void = renameSync,
  sleep: (ms: number) => void = blockingSleep,
  tries = 5,
  backoffMs = 50
): void {
  for (let tryNo = 1; ; tryNo++) {
    try {
      rename(from, to)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? ''
      if (!TRANSIENT.has(code) || tryNo >= tries) throw err
      sleep(backoffMs * tryNo)
    }
  }
}
