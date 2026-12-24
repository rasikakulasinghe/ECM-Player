import { dirname, join } from 'node:path'
import { pathKey } from './pathKey'

const MAX_UNIQUE_SUFFIX_ATTEMPTS = 1000

// Write failures that mean "this place can't take files" (read-only media such
// as a CD, no permission, full, busy, failing or disconnected drive, folder gone, name too long there) -- try the next folder.
const UNWRITABLE_CODES = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOENT', 'ENOSPC', 'EBUSY', 'EIO', 'UNKNOWN', 'ENAMETOOLONG', 'ENOTDIR', 'EMFILE'])

export class NoFreeNameError extends Error {
  constructor(name: string) {
    super(`Could not find a free filename for "${name}" after ${MAX_UNIQUE_SUFFIX_ATTEMPTS} attempts.`)
    this.name = 'NoFreeNameError'
  }
}

/**
 * Reserves `<dir>/<stem><suffix><ext>` if free, otherwise the next free
 * `<dir>/<stem><suffix> (N)<ext>`, so a second capture of the same
 * (recordingId, frame) never overwrites the first. `reserved` holds paths
 * handed out but not yet written: the exists check and the write aren't atomic
 * on their own. The caller removes the path from it once the write finishes.
 */
export function uniqueOutputPath(
  dir: string,
  stem: string,
  suffix: string,
  ext: string,
  reserved: Set<string>,
  exists: (path: string) => boolean
): string {
  for (let n = 1; n <= MAX_UNIQUE_SUFFIX_ATTEMPTS; n++) {
    const candidate = join(dir, n === 1 ? `${stem}${suffix}${ext}` : `${stem}${suffix} (${n})${ext}`)
    // F10: a reserved path spelt with another case or separator is the same file on Windows.
    const key = pathKey(candidate)
    if (!exists(candidate) && ![...reserved].some((r) => pathKey(r) === key)) {
      reserved.add(candidate)
      return candidate
    }
  }
  throw new NoFreeNameError(`${stem}${suffix}${ext}`)
}

export interface PictureWriteIo {
  exists: (path: string) => boolean
  mkdir: (dir: string) => Promise<unknown>
  /** Writes the whole file or nothing. */
  write: (path: string) => Promise<unknown>
}

/**
 * Writes a new picture into the first of `folders` that can take it, and returns its path (still held in
 * `reserved`) and whether it went to a fallback folder. A folder is only created when its parent already
 * exists, so a moved or deleted visit folder is never recreated.
 */
export async function writeInFirstFolder(
  folders: readonly string[],
  name: { stem: string; suffix: string; ext: string },
  reserved: Set<string>,
  io: PictureWriteIo
): Promise<{ path: string; elsewhere: boolean }> {
  let lastError: unknown = null
  for (const [i, dir] of folders.entries()) {
    let out: string | null = null
    try {
      if (!io.exists(dir)) {
        if (!io.exists(dirname(dir))) continue
        // Another capture may have made it meanwhile (CR-25): `mkdir` must accept that.
        await io.mkdir(dir)
      }
      out = uniqueOutputPath(dir, name.stem, name.suffix, name.ext, reserved, io.exists)
      await io.write(out)
      return { path: out, elsewhere: i > 0 }
    } catch (err) {
      if (out) reserved.delete(out)
      lastError = err
      const code = (err as NodeJS.ErrnoException).code
      if (!(err instanceof NoFreeNameError) && !UNWRITABLE_CODES.has(code ?? '')) throw err
    }
  }
  throw lastError ?? new Error('No folder could take the picture.')
}
