import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isOutside, isSafeRelativePath } from './packagePaths'

export interface RefFs {
  existsSync: (path: string) => boolean
  readdirSync: (path: string) => string[]
}

const NODE_FS: RefFs = { existsSync, readdirSync: (path) => readdirSync(path) }

/**
 * The file a DICOMDIR record points at (Referenced File ID, 0004,1500), or null. Multi-valued components
 * are backslash-joined by the DICOM standard whatever the host's separator is. The value comes from the
 * disc, so one that is not a plain relative path inside the disc/folder is refused (V-12).
 */
export function resolveReferencedFile(dicomDirFolder: string, raw: string | undefined, io: RefFs = NODE_FS): string | null {
  // Split on both separators: a crafted value may use `/`.
  if (!raw || !isSafeRelativePath(raw)) return null
  const parts = raw.split(/[\\/]/).filter(Boolean)
  if (parts.length === 0) return null
  const joined = join(dicomDirFolder, ...parts)
  if (isOutside(dicomDirFolder, joined)) return null
  if (io.existsSync(joined)) return joined
  // Some burned media use the opposite case for the file name.
  const altName = parts[parts.length - 1]
  try {
    const found = io.readdirSync(dirname(joined)).find((f) => f.toLowerCase() === altName.toLowerCase())
    return found ? join(dirname(joined), found) : null
  } catch {
    return null
  }
}
