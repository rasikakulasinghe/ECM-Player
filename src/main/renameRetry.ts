import { promises as fsp } from 'node:fs'

/** Windows reports these while an antivirus scan or the indexer briefly holds a file or folder. */
const TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES'])

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * A rename that retries a few times on transient Windows locks (EPERM/EBUSY/EACCES), so a finished
 * conversion, cache file or import copy is not thrown away because a scanner was looking at it. Any
 * other error, or the last failed try, is rethrown. Asynchronous (F8): the back-off never blocks the
 * main process.
 */
export async function renameWithRetry(
  from: string,
  to: string,
  rename: (from: string, to: string) => void | Promise<void> = fsp.rename,
  sleep: (ms: number) => Promise<void> = pause,
  tries = 5,
  backoffMs = 50
): Promise<void> {
  for (let tryNo = 1; ; tryNo++) {
    try {
      await rename(from, to)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? ''
      if (!TRANSIENT.has(code) || tryNo >= tries) throw err
      await sleep(backoffMs * tryNo)
    }
  }
}
