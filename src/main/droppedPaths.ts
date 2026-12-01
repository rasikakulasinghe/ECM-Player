import { stat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'

export type PathKind = 'file' | 'directory' | 'other' | 'missing'

/** True for a list (possibly empty) of non-empty absolute path strings (renderer input to `library:addPaths`). */
export function isPathList(paths: unknown): paths is string[] {
  return Array.isArray(paths) && paths.every((p) => typeof p === 'string' && p.length > 0 && isAbsolute(p))
}

/**
 * Guide §7 drop onto the compare chooser: regular files go on to the library import, in drop
 * order; folders are reported (never walked), and anything else or unreadable is skipped.
 */
export async function partitionDroppedPaths(
  paths: readonly string[],
  kindOf: (p: string) => Promise<PathKind>
): Promise<{ files: string[]; skipped: string[] }> {
  const files: string[] = []
  const skipped: string[] = []
  const kinds = await Promise.all(paths.map((p) => kindOf(p)))
  for (const [i, p] of paths.entries()) {
    const kind = kinds[i]
    const name = basename(p) || p
    if (kind === 'file') files.push(p)
    else if (kind === 'directory') skipped.push(`${name}: drop files, not folders`)
    else skipped.push(`${name}: could not read this file`)
  }
  return { files, skipped }
}

/** What a dropped path is on disk. Async so a slow or offline network drive doesn't freeze the main process. */
export async function pathKind(p: string): Promise<PathKind> {
  try {
    const st = await stat(p)
    return st.isFile() ? 'file' : st.isDirectory() ? 'directory' : 'other'
  } catch {
    return 'missing'
  }
}
