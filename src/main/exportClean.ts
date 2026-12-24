import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { ChecksumMismatchError, copyViaPart, fsyncPath, sha1Stream } from './partFiles'
import { CannotCleanError, cleanPicture } from './pictureClean'

// Electron-free: how one file is copied into an export.

export { CannotCleanError } from './pictureClean'

export interface CleanDeps {
  /** Copies a video's picture and sound streams, untouched, into a new file without any tags (`ffmpeg.ts`). */
  copyVideo: (input: string, output: string, extension: string, signal?: AbortSignal) => Promise<void>
  /** Free bytes on the drive holding `path`, or null when unknown. */
  freeBytes: (path: string) => number | null
}

export const DISK_FULL_MESSAGE = 'There is not enough free space where the export is saved.'

/** ffmpeg reports a full disk only in its message (`execFile` puts its stderr there). */
export function isDiskFull(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown; stderr?: unknown } | null
  return e?.code === 'ENOSPC' || /no space left on device|ENOSPC/i.test(`${String(e?.message ?? '')} ${String(e?.stderr ?? '')}`)
}

/**
 * An exact copy, checked against the original (N51): the checksum is the source's, and the copy is read back
 * and must match it. Rejects, failing the export, when either file can't be read or they differ.
 */
export async function copyVerified(sourcePath: string, destPath: string): Promise<string> {
  const sha1 = await sha1Stream(sourcePath)
  try {
    await copyViaPart(sourcePath, destPath, sha1)
  } catch (err) {
    if (err instanceof ChecksumMismatchError) throw new Error('A copied file does not match the original, so the export was stopped. The drive may be damaged; try another one.')
    throw err
  }
  return sha1
}

/**
 * Writes `source` without its tags to `output` and returns the checksum of what was written. Throws
 * `CannotCleanError` when that isn't possible for this file; any other error (the source can't be read,
 * the drive is full, the export was stopped) is a failure of the whole export. Never falls back to a plain copy (N52).
 */
export async function writeCleanCopy(
  source: { path: string; kind: string; extension: string },
  output: string,
  deps: CleanDeps,
  signal?: AbortSignal
): Promise<string> {
  if (source.kind === 'image') return writeCleanPicture(source.path, output)
  if (source.kind !== 'video') throw new CannotCleanError('Not a video or a picture.')
  // N51: a source that can't be read is an error, not a file without a clean copy.
  await sha1Stream(source.path)
  try {
    await deps.copyVideo(source.path, output, source.extension, signal)
  } catch (err) {
    if (signal?.aborted) throw err
    await fsp.rm(output, { force: true })
    const free = deps.freeBytes(output)
    if (isDiskFull(err) || (free !== null && free < (await fsp.stat(source.path)).size)) throw new Error(DISK_FULL_MESSAGE)
    throw new CannotCleanError(err instanceof Error ? err.message : String(err))
  }
  await fsyncPath(output)
  return sha1Stream(output)
}

/** The same for a picture, also one whose name says nothing about its type (a drawing's base picture). */
export async function writeCleanPicture(source: string, output: string): Promise<string> {
  let bytes: Buffer
  try {
    bytes = await fsp.readFile(source)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ERR_FS_FILE_TOO_LARGE') throw new CannotCleanError('The picture is too large.')
    throw err
  }
  const cleaned = cleanPicture(bytes)
  await fsp.writeFile(output, cleaned)
  await fsyncPath(output)
  const written = await sha1Stream(output)
  if (written !== createHash('sha1').update(cleaned).digest('hex')) throw new Error('A copied picture does not match the original. The drive may be damaged.')
  return written
}
