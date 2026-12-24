import { realpathSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { safeNameSegment } from '@shared/fileNameSlug'

/**
 * Path rules for reading an export package (BUG-REVIEW A-1/A-2/A-45/E-25/E-41/E-42/V-10).
 * Everything in a package's JSON is untrusted: a crafted `export.json` must never make
 * Import read or write a file outside the package or the chosen import folder.
 */

export const UNSAFE_PACKAGE_MESSAGE = "This package contains unsafe file paths and can't be imported."

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A plain relative path: not empty or absolute, with no drive prefix, `:` or NUL, and no segment that
 * is empty or only dots/spaces. Windows trims trailing dots and spaces, so `.. ` acts as `..`.
 */
export function isSafeRelativePath(rel: unknown): rel is string {
  if (typeof rel !== 'string' || rel === '') return false
  if (rel.includes(':') || rel.includes('\0')) return false
  if (isAbsolute(rel) || rel.startsWith('/') || rel.startsWith('\\')) return false
  return rel.split(/[\\/]/).every((segment) => segment.replace(/[. ]+$/, '') !== '')
}

/** True when `child` is not `parent` itself and not inside it (a different drive counts as outside). */
export function isOutside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child))
  return rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)
}

/** `rel` resolved under `root`, or null unless it is a safe relative path that lands strictly inside `root`. */
export function safePackagePath(root: string, rel: unknown): string | null {
  if (!isSafeRelativePath(rel)) return null
  const full = resolve(root, rel)
  return full !== resolve(root) && !isOutside(root, full) ? full : null
}

/**
 * A file inside the package: `safePackagePath`, plus a check that a symlink or junction inside the
 * package doesn't lead outside it. A path that doesn't exist is returned as-is; callers check existsSync.
 */
export function packageFile(folderPath: string, rel: string): string | null {
  const full = safePackagePath(folderPath, rel)
  if (!full) return null
  let realFull: string
  try {
    realFull = realpathSync(full)
  } catch {
    return full
  }
  try {
    return isOutside(realpathSync(folderPath), realFull) ? null : full
  } catch {
    return null
  }
}

export function isValidExportId(id: unknown): id is string {
  return typeof id === 'string' && UUID_RE.test(id)
}

/** `playlists/<name>.json`, as export.ts writes it. */
export function isValidPlaylistFileName(fileName: unknown): fileName is string {
  return isSafeRelativePath(fileName) && /^playlists\/[^\\/]+\.json$/.test(fileName)
}

/** A checksummed file: a media file under `media/`, or a v3 annotation base `annotations/<name>.png`. */
export function isValidChecksumKey(key: string): boolean {
  return isSafeRelativePath(key) && (/^media[\\/][^\\/]/.test(key) || /^annotations\/[^\\/]+\.png$/.test(key))
}

/** A media file a playlist lists, in a package without checksums: a checksum key that is under `media/`. */
export function isValidMediaPath(path: string): boolean {
  return isValidChecksumKey(path) && /^media[\\/]/.test(path)
}

/** The kind of the first unsafe entry in an `export.json` (never the entry itself -- keys can hold patient names), or null when safe. */
export function findUnsafeManifestEntry(manifest: {
  exportId?: unknown
  playlists?: unknown
  checksums?: unknown
}): string | null {
  if (!isValidExportId(manifest.exportId)) return 'exportId'
  if (!Array.isArray(manifest.playlists)) return 'playlists'
  for (const ref of manifest.playlists as { fileName?: unknown }[]) {
    if (!isValidPlaylistFileName(ref?.fileName)) return 'playlist file'
  }
  if (manifest.checksums !== undefined) {
    if (manifest.checksums === null || typeof manifest.checksums !== 'object' || Array.isArray(manifest.checksums)) return 'checksums'
    for (const key of Object.keys(manifest.checksums)) {
      if (!isValidChecksumKey(key)) return 'file'
    }
  }
  return null
}

/** A patient name made into one safe folder name, never `.`/`..`, a device name, or the shared "Unlinked files" folder. */
export function safeFolderName(name: string): string {
  const folder = safeNameSegment(name, { fallback: 'Patient' })
  return folder.toLowerCase() === 'unlinked files' ? `${folder} (patient)` : folder
}
