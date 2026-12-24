import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { uniqueFolderName } from '@shared/exportName'
import { withRegisteredPartial } from './partials'
import { renameWithRetry } from './renameRetry'

// Electron-free `.part` → rename helpers for outputs in folders the app doesn't
// own (export packages, import copies), so they can be unit-tested.

/**
 * Creates `<destinationFolder>/<name>.part` for an export named `wanted` and returns its path (A-46).
 * A name is free only when neither "<name>" nor "<name>.part" exists. Created non-recursively, so a
 * folder that appeared meanwhile (another export) moves on to the next "(n)".
 */
export function reservePartFolder(destinationFolder: string, wanted: string): string {
  const nameTaken = (candidate: string): boolean =>
    existsSync(join(destinationFolder, candidate)) || existsSync(join(destinationFolder, `${candidate}.part`))
  for (let attempt = 0; attempt < 50; attempt++) {
    const partRoot = join(destinationFolder, `${uniqueFolderName(wanted, nameTaken)}.part`)
    try {
      mkdirSync(partRoot)
      return partRoot
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  throw new Error('Could not create the export folder.')
}

/** Windows errors an antivirus scanner or indexer causes while it briefly holds a file open. */
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RENAME_TRIES = 5

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Renames a finished "<name>.part" folder to the first free "<name>" / "<name> (n)"; returns the final path.
 * A transient EPERM/EBUSY/EACCES with the target absent retries the same name with a short back-off
 * (a scanner holding the folder must not cost the finished export); a target that exists moves on to
 * the next "(n)"; anything else is rethrown.
 */
export async function renamePartFolderToFinal(
  destinationFolder: string,
  wanted: string,
  partRoot: string,
  rename: (from: string, to: string) => Promise<void> = fsp.rename,
  backoffMs = 100
): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    // "<name>.part" itself exists (it is ours), so only the final name decides here.
    const finalPath = join(destinationFolder, uniqueFolderName(wanted, (candidate) => existsSync(join(destinationFolder, candidate))))
    for (let tryNo = 1; ; tryNo++) {
      try {
        await rename(partRoot, finalPath)
        return finalPath
      } catch (err) {
        // Taken meanwhile (another export finished under this name): try the next "(n)".
        if (existsSync(finalPath)) break
        const code = (err as NodeJS.ErrnoException).code ?? ''
        if (!TRANSIENT_RENAME_CODES.has(code) || tryNo >= RENAME_TRIES) throw err
        await pause(backoffMs * tryNo)
      }
    }
  }
  throw new Error('Could not find a free name for the finished export folder.')
}

/** A copy whose bytes don't match the checksum it was copied against (the source is damaged or changing). */
export class ChecksumMismatchError extends Error {
  constructor(sourcePath: string) {
    super(`The copy of ${sourcePath} does not match the package checksum (the file may be damaged).`)
    this.name = 'ChecksumMismatchError'
  }
}

/** SHA-1 of a file, streamed (never the whole file in memory, never blocking the main thread). */
export function sha1Stream(path: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha1')
    const stream = createReadStream(path, { signal })
    stream.on('error', reject)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

/**
 * Makes `destPath` a complete copy of `sourcePath` (E-43). With a known checksum, an existing file
 * is reused only when its SHA-1 matches -- a copy cut off by an earlier crash is copied again. With
 * no known checksum (`undefined`, or '' when export could not hash the file) an existing file is
 * reused, as before. The copy goes to a registered "<dest>.part" and is renamed over the destination
 * once complete, so a truncated file never sits under the final name.
 */
export async function copyViaPart(sourcePath: string, destPath: string, expectedSha1: string | undefined): Promise<'reused' | 'copied'> {
  if (existsSync(destPath)) {
    if (!expectedSha1) return 'reused'
    const actual = await sha1Stream(destPath).catch(() => '')
    if (actual === expectedSha1) return 'reused'
  }
  const part = `${destPath}.part`
  await withRegisteredPartial(
    part,
    async () => {
      await fsp.copyFile(sourcePath, part)
      // N12: a copy from a CD keeps the read-only attribute, and could then be neither synced nor replaced.
      await fsp.chmod(part, (await fsp.stat(part)).mode | 0o200)
      await fsyncPath(part)
      // F7: a damaged or still-changing source must not be imported as good.
      if (expectedSha1) {
        const copied = await sha1Stream(part)
        if (copied !== expectedSha1) throw new ChecksumMismatchError(sourcePath)
      }
      await renameWithRetry(part, destPath)
    },
    () => fsp.rm(part, { force: true })
  )
  return 'copied'
}

/**
 * Copies one file of an import package. A source that is damaged or can't be read is that file's own problem and
 * is returned, so the rest still import (F7, N13); a full disk or an unwritable destination throws. The error
 * doesn't say which side failed, so the source is read on its own; if it can be, the copy is tried once more,
 * as a stick or a scanner may only have been busy for a moment.
 */
export async function copyPackageFile(
  sourcePath: string,
  destPath: string,
  expectedSha1: string | undefined,
  copy: typeof copyViaPart = copyViaPart
): Promise<'damaged' | 'unreadable' | null> {
  for (let tryNo = 1; ; tryNo++) {
    try {
      await copy(sourcePath, destPath, expectedSha1)
      return null
    } catch (err) {
      if (err instanceof ChecksumMismatchError) return 'damaged'
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw err
      const readable = await sha1Stream(sourcePath).then(
        () => true,
        () => false
      )
      if (!readable) return 'unreadable'
      if (tryNo === 2) throw err
    }
  }
}

/** Flushes a written file to disk before it is renamed into place (F7), so a power loss can't leave an empty file. */
export async function fsyncPath(path: string): Promise<void> {
  const handle = await fsp.open(path, 'r+')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/**
 * Writes `bytes` to `tempPath` and renames it over `finalPath` (A-47, A-48), so a reader never sees a
 * truncated file under the final name. `tempPath` is registered first, so a crash leaves nothing behind
 * at the next startup; on any failure it is removed (or stays registered if locked) and the error is rethrown.
 * Use `<final>.part` for a new file and a hidden `.tmp` beside the target for an in-place overwrite.
 */
export async function writeFileViaTemp(finalPath: string, tempPath: string, bytes: Uint8Array): Promise<void> {
  await withRegisteredPartial(
    tempPath,
    async () => {
      const handle = await fsp.open(tempPath, 'w')
      try {
        await handle.writeFile(bytes)
        await handle.sync()
      } finally {
        await handle.close()
      }
      // F7: a brief antivirus lock must not fail the save.
      await renameWithRetry(tempPath, finalPath)
    },
    () => fsp.rm(tempPath, { force: true })
  )
}
