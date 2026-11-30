import { createHash } from 'node:crypto'
import { existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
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

/**
 * Returns a writer that produces `outPath` once: returns it if already cached,
 * else runs `write` into `partPath` and renames it into place on success (a
 * crash never leaves a truncated file under the final name). Concurrent calls
 * for one `outPath` share one run; a failure reaches them all, removes the
 * partial, and clears the entry so a later call retries.
 */
export function createCachedWriter(): (outPath: string, partPath: string, write: (partPath: string) => Promise<unknown>) => Promise<string> {
  const inFlight = new Map<string, Promise<string>>()
  return (outPath, partPath, write) => {
    if (existsSync(outPath)) return Promise.resolve(outPath)
    const pending = inFlight.get(outPath)
    if (pending) return pending
    const run = (async (): Promise<string> => {
      try {
        await write(partPath)
        renameSync(partPath, outPath)
        return outPath
      } catch (err) {
        try {
          rmSync(partPath, { force: true })
        } catch {
          // Swept at the next startup.
        }
        throw err
      } finally {
        inFlight.delete(outPath)
      }
    })()
    inFlight.set(outPath, run)
    return run
  }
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
