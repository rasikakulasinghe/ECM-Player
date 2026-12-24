import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { isOutside, isSafeRelativePath } from './packagePaths'

/**
 * Finds the files a DICOMDIR's records point at (Referenced File ID, 0004,1500); null when there is none.
 * Multi-valued components are backslash-joined by the DICOM standard whatever the host's separator is. The
 * value comes from the disc, so one that is not a plain relative path inside the disc/folder is refused
 * (V-12). Each folder is listed once, without blocking: a disc can hold thousands of files and be slow (N42).
 */
export function createRefResolver(dicomDirFolder: string, list: (folder: string) => Promise<string[]> = readdir): (raw: string | undefined) => Promise<string | null> {
  const listed = new Map<string, Promise<Map<string, string>>>()
  /** The folder's names, each also under its lower-case form: some burned media use the opposite case. */
  const namesIn = (folder: string): Promise<Map<string, string>> => {
    let names = listed.get(folder)
    if (!names) {
      names = list(folder).then(
        (found) => new Map([...found.map((name): [string, string] => [name.toLowerCase(), name]), ...found.map((name): [string, string] => [name, name])]),
        () => new Map<string, string>()
      )
      listed.set(folder, names)
    }
    return names
  }
  return async (raw) => {
    // Split on both separators: a crafted value may use `/`.
    if (!raw || !isSafeRelativePath(raw)) return null
    const parts = raw.split(/[\\/]/).filter(Boolean)
    if (parts.length === 0) return null
    const joined = join(dicomDirFolder, ...parts)
    if (isOutside(dicomDirFolder, joined)) return null
    const names = await namesIn(dirname(joined))
    const found = names.get(basename(joined)) ?? names.get(basename(joined).toLowerCase())
    return found ? join(dirname(joined), found) : null
  }
}
