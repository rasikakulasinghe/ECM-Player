import { createHash } from 'node:crypto'
import { renameWithRetry } from './renameRetry'
import { existsSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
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

export interface CacheFile {
  name: string
  size: number
  mtimeMs: number
}

const DAY_MS = 24 * 60 * 60 * 1000
const CACHE_MAX_AGE_MS = 30 * DAY_MS
const CACHE_MAX_BYTES = 10 * 1024 * 1024 * 1024

/**
 * Which cache files to delete: transcoded proxies not used for `maxAgeMs`, then the least recently used
 * until the proxies fit in `maxBytes`. Thumbnails are tiny and don't count toward the budget (F12); one
 * that no library row points at any more (`referencedThumbs`, lower-cased file names) is an orphan and
 * goes too (D11) -- never when no thumbnail is referenced at all, so an empty or reset database can't
 * wipe them. Anything touched in the last day is never chosen: it may be playing now. Cache hits refresh
 * mtime (`touchCacheFile`), so mtime is last use; a future mtime counts as now.
 */
export function selectCacheEvictions(
  files: readonly CacheFile[],
  now: number,
  maxAgeMs = CACHE_MAX_AGE_MS,
  maxBytes = CACHE_MAX_BYTES,
  referencedThumbs?: ReadonlySet<string>
): string[] {
  const age = (f: CacheFile): number => now - Math.min(f.mtimeMs, now)
  const isThumb = (f: CacheFile): boolean => f.name.endsWith('.thumb.jpg')
  const settled = files.filter((f) => !f.name.includes('.part.') && age(f) >= DAY_MS)
  const evict = new Set<string>()
  if (referencedThumbs && referencedThumbs.size > 0) {
    for (const f of settled) if (isThumb(f) && !referencedThumbs.has(f.name.toLowerCase())) evict.add(f.name)
  }
  const proxies = files.filter((f) => !isThumb(f))
  const candidates = settled.filter((f) => !isThumb(f))
  for (const f of candidates) if (age(f) >= maxAgeMs) evict.add(f.name)
  let total = proxies.reduce((n, f) => n + f.size, 0) - candidates.filter((f) => evict.has(f.name)).reduce((n, f) => n + f.size, 0)
  for (const f of [...candidates].sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total <= maxBytes) break
    if (evict.has(f.name)) continue
    evict.add(f.name)
    total -= f.size
  }
  return [...evict]
}

/** Marks a cache file as used just now (best effort). */
function touchCacheFile(path: string): void {
  try {
    const now = new Date()
    utimesSync(path, now, now)
  } catch {
    // Eviction then sees an older mtime -- harmless.
  }
}

/** Deletes the files `selectCacheEvictions` picks from `dir`; a locked one is retried next startup. */
export function evictCacheIn(dir: string, now = Date.now(), referencedThumbs?: ReadonlySet<string>): number {
  const files: CacheFile[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    try {
      const st = statSync(join(dir, entry.name))
      // A future mtime (clock change, copied file) would keep the file "new" for ever: restamp it now (F12).
      if (st.mtimeMs > now) touchCacheFile(join(dir, entry.name))
      files.push({ name: entry.name, size: st.size, mtimeMs: Math.min(st.mtimeMs, now) })
    } catch {
      // Vanished meanwhile.
    }
  }
  let removed = 0
  for (const name of selectCacheEvictions(files, now, undefined, undefined, referencedThumbs)) {
    try {
      rmSync(join(dir, name), { force: true })
      removed++
    } catch {
      // Locked -- next time.
    }
  }
  return removed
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
        await renameWithRetry(partPath, outPath)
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
    if (existsSync(outPath)) {
      touchCacheFile(outPath)
      return Promise.resolve(outPath)
    }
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

/**
 * ffmpeg container flags for a converter output: a `.part` name (written, then
 * renamed) hides the real extension, so the container is named explicitly --
 * image2 for a PNG still, Matroska for the lossless archive, MP4 otherwise. None for any other path (e.g. a PNG
 * sequence's `frame_%05d.png` pattern inside its `.part` folder).
 */
export function partContainerArgs(finalOutput: string, format: string): string[] {
  if (!finalOutput.toLowerCase().endsWith('.part')) return []
  if (format === 'png-still') return ['-f', 'image2', '-update', '1']
  return ['-f', format === 'lossless-mkv' ? 'matroska' : 'mp4']
}

/** Runs `work` when at least `everyMs` have passed since it last ran; its failure is left for the next time. */
export function notMoreOftenThan(everyMs: number, work: () => unknown, now: () => number = Date.now): () => void {
  let last = -Infinity
  return () => {
    if (now() - last < everyMs) return
    last = now()
    try {
      work()
    } catch {
      // Tried again after `everyMs`.
    }
  }
}
