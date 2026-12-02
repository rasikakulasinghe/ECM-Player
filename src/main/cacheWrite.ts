import { createHash } from 'node:crypto'
import { renameWithRetry } from './renameRetry'
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Electron-free helpers behind `ffmpeg.ts`'s proxy / thumbnail cache, so they can be unit-tested.

/** The legacy path-only key (also the fallback when the source can't be stat'ed). */
export function pathHash(filePath: string): string {
  return createHash('sha1').update(filePath).digest('hex')
}

/**
 * Cache key for a source file's proxy / thumbnail: its path plus size and
 * modification time, so a source edited in place gets a fresh proxy instead of
 * the stale one. Falls back to the path alone if the file can't be stat'ed.
 */
export function cacheKeyFor(filePath: string): string {
  try {
    const st = statSync(filePath)
    return createHash('sha1').update(`${filePath}|${st.size}|${st.mtimeMs}`).digest('hex')
  } catch {
    return pathHash(filePath)
  }
}

/** Removes `*.part.*` leftovers of cache writes a crash or quit interrupted; a locked one is retried next time. */
export function sweepPartsIn(dir: string): void {
  for (const name of readdirSync(dir)) {
    if (!name.includes('.part.')) continue
    try {
      rmSync(join(dir, name), { force: true, recursive: true })
    } catch {
      // Still locked -- retried at the next startup.
    }
  }
}

/** The rejection a caller gets when its own `signal` aborts. */
export function abortError(): Error {
  const err = new Error('Aborted')
  err.name = 'AbortError'
  return err
}

export type CachedWriter = (
  outPath: string,
  partPath: string,
  write: (partPath: string, signal: AbortSignal) => Promise<unknown>,
  signal?: AbortSignal
) => Promise<string>

interface Entry {
  run: Promise<string>
  controller: AbortController
  /** Live callers that passed a signal and haven't aborted. */
  abortable: number
  /** A caller without a signal joined: nobody else's cancel may stop the run. */
  pinned: boolean
}

/**
 * Returns a writer that produces `outPath` once: returns it if already cached,
 * else runs `write` into `partPath` and renames it into place on success (a
 * crash never leaves a truncated file under the final name). Concurrent calls
 * for one `outPath` share one run; a failure reaches them all, removes the
 * partial, and clears the entry so a later call retries.
 *
 * A caller may pass a `signal`: when it aborts, that caller rejects with an
 * `AbortError` at once. The shared run itself (the `signal` handed to `write`)
 * is aborted only when every waiter has aborted and none joined without a
 * signal -- so a signal-less caller is never stopped by someone else's cancel.
 */
export function createCachedWriter(): CachedWriter {
  const inFlight = new Map<string, Entry>()

  function start(outPath: string, partPath: string, write: (partPath: string, signal: AbortSignal) => Promise<unknown>): Entry {
    const controller = new AbortController()
    const entry: Entry = { run: Promise.resolve(outPath), controller, abortable: 0, pinned: false }
    entry.run = (async (): Promise<string> => {
      try {
        await write(partPath, controller.signal)
        if (controller.signal.aborted) throw abortError()
        renameWithRetry(partPath, outPath)
        return outPath
      } catch (err) {
        try {
          rmSync(partPath, { force: true })
        } catch {
          // Swept at the next startup.
        }
        throw err
      } finally {
        if (inFlight.get(outPath) === entry) inFlight.delete(outPath)
      }
    })()
    // Every waiter attaches its own handlers; this keeps an abandoned run's rejection from going unhandled.
    entry.run.catch(() => undefined)
    inFlight.set(outPath, entry)
    return entry
  }

  const writer: CachedWriter = (outPath, partPath, write, signal) => {
    if (signal?.aborted) return Promise.reject(abortError())
    if (existsSync(outPath)) return Promise.resolve(outPath)
    const pending = inFlight.get(outPath)
    // A run already being aborted can't be joined: wait for it to clean up its partial, then start afresh.
    if (pending && pending.controller.signal.aborted) {
      return pending.run.then(
        () => writer(outPath, partPath, write, signal),
        () => writer(outPath, partPath, write, signal)
      )
    }
    const entry = pending ?? start(outPath, partPath, write)
    if (!signal) {
      entry.pinned = true
      return entry.run
    }
    entry.abortable++
    return new Promise<string>((resolve, reject) => {
      let done = false
      const onAbort = (): void => {
        if (done) return
        done = true
        reject(abortError())
        entry.abortable--
        if (entry.abortable === 0 && !entry.pinned && inFlight.get(outPath) === entry) entry.controller.abort()
      }
      signal.addEventListener('abort', onAbort, { once: true })
      entry.run.then(
        (v) => {
          if (done) return
          done = true
          signal.removeEventListener('abort', onAbort)
          resolve(v)
        },
        (err) => {
          if (done) return
          done = true
          signal.removeEventListener('abort', onAbort)
          reject(err)
        }
      )
    })
  }
  return writer
}

/** Runs `copy`; if it throws, removes the partial destination via `remove` (its own failure swallowed) and rethrows the original error. */
export async function copyOrDiscard<T>(copy: () => Promise<T>, remove: () => Promise<unknown>): Promise<T> {
  try {
    return await copy()
  } catch (err) {
    await remove().catch(() => undefined)
    throw err
  }
}

/**
 * ffmpeg container flags for a converter output: a `.part` name (written, then
 * renamed) hides the real extension, so the container is named explicitly --
 * image2 for a PNG still, MP4 otherwise. None for any other path (e.g. a PNG
 * sequence's `frame_%05d.png` pattern inside its `.part` folder).
 */
export function partContainerArgs(finalOutput: string, format: string): string[] {
  if (!finalOutput.toLowerCase().endsWith('.part')) return []
  return format === 'png-still' ? ['-f', 'image2', '-update', '1'] : ['-f', 'mp4']
}
