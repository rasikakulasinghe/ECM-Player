import { mkdir, open, readdir, stat, statfs } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { abortError } from './cacheWrite'

// Electron-free recursive copy for "Copy the disc to this PC first". `fs.cp` can't be stopped and
// reports nothing, and a read from a scratched disc can hang for minutes.

const CHUNK_BYTES = 1024 * 1024

export interface DiscCopy {
  /** Resolves when everything is copied; rejects with an `AbortError` as soon as the signal aborts. */
  done: Promise<void>
  /**
   * Resolves (never rejects) once nothing is reading or writing any more, which can be long after
   * `done` rejected: only then can the destination be removed.
   */
  settled: Promise<void>
}

/** `work`, or an `AbortError` the moment `signal` aborts; `work` itself carries on until it returns. */
export function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError())
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

async function driveFreeBytes(folder: string): Promise<number | null> {
  try {
    const s = await statfs(folder)
    return s.bavail * s.bsize
  } catch {
    return null
  }
}

const formatMb = (bytes: number): string => `${Math.ceil(bytes / (1024 * 1024))} MB`

/**
 * Copies the folder `from` to `to`, reporting bytes copied against the total. Symbolic links are
 * left out (discs have none, and following one could leave the disc).
 */
export function startDiscCopy(
  from: string,
  to: string,
  o: {
    signal: AbortSignal
    onProgress?: (copiedBytes: number, totalBytes: number) => void
    openFile?: typeof open
    /** Free bytes where `to` goes; null when it can't be told. Defaults to the drive's free space. */
    freeBytes?: (folder: string) => Promise<number | null>
  }
): DiscCopy {
  const openFile = o.openFile ?? open
  const freeBytes = o.freeBytes ?? driveFreeBytes
  const stopIfAborted = (): void => {
    if (o.signal.aborted) throw abortError()
  }

  const folders: string[] = ['']
  const files: string[] = []
  let total = 0
  let copied = 0

  /** Everything is listed before anything is written, so the total is known up front. */
  async function list(relative: string): Promise<void> {
    stopIfAborted()
    for (const entry of await readdir(join(from, relative), { withFileTypes: true })) {
      stopIfAborted()
      const path = join(relative, entry.name)
      if (entry.isDirectory()) {
        folders.push(path)
        await list(path)
      } else if (entry.isFile()) {
        files.push(path)
        total += (await stat(join(from, path))).size
      }
    }
  }

  async function copyFile(relative: string, buffer: Buffer): Promise<void> {
    stopIfAborted()
    const source = await openFile(join(from, relative), 'r')
    try {
      stopIfAborted()
      const target = await openFile(join(to, relative), 'wx')
      try {
        for (;;) {
          stopIfAborted()
          const { bytesRead } = await source.read(buffer, 0, buffer.length, null)
          stopIfAborted()
          if (bytesRead === 0) return
          let written = 0
          while (written < bytesRead) {
            const result = await target.write(buffer, written, bytesRead - written)
            if (result.bytesWritten <= 0) throw new Error('Could not write the copy (is the disk full?).')
            written += result.bytesWritten
          }
          stopIfAborted()
          copied += bytesRead
          o.onProgress?.(copied, total)
        }
      } finally {
        await target.close()
      }
    } finally {
      await source.close()
    }
  }

  const work = (async (): Promise<void> => {
    await list('')
    // F34: refuse up front, like Export does, rather than fail part-way with the drive full.
    const free = await freeBytes(dirname(to))
    if (free !== null && free < total) {
      throw new Error(`Not enough free space to copy the disc: it needs ${formatMb(total)}, and ${formatMb(free)} is free.`)
    }
    for (const folder of folders) {
      stopIfAborted()
      await mkdir(join(to, folder), { recursive: true })
    }
    const buffer = Buffer.alloc(CHUNK_BYTES)
    for (const file of files) await copyFile(file, buffer)
  })()

  return {
    done: untilAborted(work, o.signal),
    settled: work.then(
      () => undefined,
      () => undefined
    )
  }
}

export function copyPercent(copiedBytes: number, totalBytes: number): number {
  return totalBytes > 0 ? Math.min(100, Math.floor((copiedBytes / totalBytes) * 100)) : 0
}

/**
 * Waits for `copy`. A failed or stopped one is removed once nothing writes to it, so no partial copy of
 * patient images is left behind (E-59); a stop does not wait for that. `release` is called once the
 * destination is either complete or gone.
 */
export async function finishOrRemove(copy: DiscCopy, signal: AbortSignal, remove: () => Promise<unknown>, release: () => void): Promise<void> {
  try {
    await copy.done
  } catch (err) {
    const removed = copy.settled.then(remove).then(release, release)
    if (!signal.aborted) await removed
    throw err
  }
  release()
}

/** The "copy the disc" calls under way, so that closing the app can ask first and then stop them. */
export function createCopyRegistry() {
  /** One per call that has not answered yet (a stopped one has). */
  const running = new Set<AbortController>()
  /** Copies whose reads or writes have not all returned, stopped ones included. */
  const unsettled = new Set<Promise<void>>()
  return {
    /** Runs one call, stoppable by `abortAll`. Null when stopped. */
    async run<T>(task: (signal: AbortSignal, track: (copy: DiscCopy) => void) => Promise<T>): Promise<T | null> {
      const controller = new AbortController()
      running.add(controller)
      try {
        return await task(controller.signal, (copy) => {
          unsettled.add(copy.settled)
          void copy.settled.then(() => unsettled.delete(copy.settled))
        })
      } catch (err) {
        if (controller.signal.aborted) return null
        throw err
      } finally {
        running.delete(controller)
      }
    },
    isRunning: (): boolean => running.size > 0,
    hasUnsettled: (): boolean => unsettled.size > 0,
    abortAll(): void {
      for (const controller of running) controller.abort()
    },
    /** Waits up to `timeoutMs` for stopped copies to let go of their files (a hung disc read may not). */
    async settle(timeoutMs: number): Promise<void> {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([Promise.all(unsettled), new Promise<void>((done) => (timer = setTimeout(done, timeoutMs)))])
      clearTimeout(timer)
    }
  }
}
