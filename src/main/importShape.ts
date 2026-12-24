import type { ImportMediaCheck } from '@shared/types'
import { slug } from './exportNaming'
import { isValidMediaPath } from './packagePaths'

// Pure shape check of an export package's parsed JSON, run before Import
// copies any file or writes any row. The JSON files are untrusted input: a
// damaged or hand-edited package must be refused up front rather than throw
// partway through an import.

export const DAMAGED_PACKAGE_MESSAGE = 'This export package is damaged or incomplete.'

export interface PackageShapeInput {
  manifest: unknown
  /** Parsed patients.json ([] when the file is absent). */
  patients: unknown
  /** Each playlist file the manifest names, parsed (null when the file is absent -- Import skips it). */
  playlists: unknown[]
  /** Parsed notes.json ([] when the file is absent). */
  notes: unknown
  /** Parsed bookmarks.json ([] when the file is absent). */
  bookmarks: unknown
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalMediaPath(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string'
}

/** Deeper nesting than any real playlist: refused as damaged rather than overflowing the stack (F6). */
const MAX_ITEM_DEPTH = 64
const ITEM_KINDS = new Set(['recording', 'group', 'linked_folder'])

function invalidItems(items: unknown, where: string, depth = 0): string | null {
  if (depth > MAX_ITEM_DEPTH) return `${where}: items are nested too deeply`
  if (!Array.isArray(items)) return `${where}: items is not a list`
  for (const item of items) {
    if (!isObject(item) || typeof item.kind !== 'string') return `${where}: an item has no kind`
    if (!ITEM_KINDS.has(item.kind)) return `${where}: an item has an unknown kind`
    if (item.name !== undefined && item.name !== null && typeof item.name !== 'string') return `${where}: an item name is not text`
    if (!isOptionalMediaPath(item.mediaPath)) return `${where}: an item mediaPath is not text`
    if (item.children !== undefined) {
      const nested = invalidItems(item.children, where, depth + 1)
      if (nested) return nested
    }
  }
  return null
}

/** Returns why the package's JSON is unusable, or null when its shape is fine. */
export function findInvalidPackageShape({ manifest, patients, playlists, notes, bookmarks }: PackageShapeInput): string | null {
  if (!isObject(manifest)) return 'export.json is not an object'
  if (typeof manifest.exportedAt !== 'string') return 'export.json has no exportedAt'
  if (!Array.isArray(manifest.playlists)) return 'export.json has no playlist list'
  // A string "false" would be truthy and send every file to Unlinked (F6).
  if (manifest.hidePatientNames !== undefined && typeof manifest.hidePatientNames !== 'boolean') return 'export.json hidePatientNames is not true/false'
  for (const ref of manifest.playlists) {
    if (!isObject(ref) || typeof ref.name !== 'string') return 'export.json names a playlist without a name'
  }
  if (manifest.mediaPatients !== undefined) {
    if (!isObject(manifest.mediaPatients)) return 'export.json mediaPatients is not an object'
    for (const value of Object.values(manifest.mediaPatients)) {
      if (typeof value !== 'string') return 'export.json mediaPatients has a non-text patient id'
    }
  }

  if (!Array.isArray(patients)) return 'patients.json is not a list'
  const seenPatientIds = new Set<string>()
  for (const p of patients) {
    if (!isObject(p) || typeof p.id !== 'string' || typeof p.name !== 'string') return 'patients.json has a patient without a text id and name'
    // Two entries with one id would overwrite each other and share a visit (F6).
    if (seenPatientIds.has(p.id)) return 'patients.json lists the same patient id twice'
    seenPatientIds.add(p.id)
  }

  for (const playlist of playlists) {
    if (playlist === null) continue
    if (!isObject(playlist) || typeof playlist.name !== 'string') return 'a playlist file has no name'
    const bad = invalidItems(playlist.items, `playlist "${playlist.name}"`)
    if (bad) return bad
  }

  if (!Array.isArray(notes)) return 'notes.json is not a list'
  for (const n of notes) {
    if (!isObject(n) || !isOptionalMediaPath(n.mediaPath) || typeof n.frame !== 'number' || !Number.isInteger(n.frame) || n.frame < 0 || typeof n.note !== 'string') {
      return 'notes.json has a malformed note'
    }
  }

  if (!Array.isArray(bookmarks)) return 'bookmarks.json is not a list'
  // A file bookmark has a `mediaPath`; a patient bookmark has a `patientId` naming a patient in patients.json.
  const patientIds = new Set((patients as { id: string }[]).map((p) => p.id))
  for (const b of bookmarks) {
    if (!isObject(b) || !isOptionalMediaPath(b.mediaPath) || typeof b.note !== 'string') return 'bookmarks.json has a malformed bookmark'
    if (b.patientId !== undefined && (typeof b.patientId !== 'string' || !patientIds.has(b.patientId))) {
      return 'bookmarks.json has a patient bookmark for a patient not in patients.json'
    }
  }

  return null
}

// Rules Import applies to what a package lists (BUG-REVIEW V-9), pure so they can be tested.

interface ListedItem {
  mediaPath?: string | null
  children?: ListedItem[]
}

/** True for a package made before checksums existed: what it holds is known only from its playlists (ND2). */
export function hasNoChecksums(checksums: Record<string, string> | undefined): boolean {
  return Object.keys(checksums ?? {}).length === 0
}

/** Every media path the playlists list, each once, in playlist order. */
export function listedMediaPaths(playlists: readonly ({ items: readonly ListedItem[] } | null)[]): string[] {
  const out = new Set<string>()
  const walk = (items: readonly ListedItem[]): void => {
    for (const item of items) {
      if (item.mediaPath) out.add(item.mediaPath)
      walk(item.children ?? [])
    }
  }
  for (const playlist of playlists) if (playlist) walk(playlist.items)
  return [...out]
}

/**
 * The package-relative paths Import treats as media: every checksummed file except the annotation bases,
 * or, in a package without checksums, the files its playlists list (N2).
 */
export function mediaKeysToImport(checksums: Record<string, string> | undefined, playlists: readonly ({ items: readonly ListedItem[] } | null)[]): string[] {
  if (hasNoChecksums(checksums)) return listedMediaPaths(playlists)
  return Object.keys(checksums ?? {}).filter((p) => !/^annotations[\\/]/.test(p))
}

/** True when a package without checksums lists a file anywhere but under `media/`: the whole package is refused. */
export function listsUnsafeMedia(checksums: Record<string, string> | undefined, playlists: readonly ({ items: readonly ListedItem[] } | null)[]): boolean {
  return hasNoChecksums(checksums) && listedMediaPaths(playlists).some((p) => !isValidMediaPath(p))
}

/** What the check step says about one file. Without a checksum there is nothing to check it against, so it is never "ok". */
export function mediaStatus(expectedSha1: string | undefined, file: { exists: boolean; sha1: string | null }): ImportMediaCheck['status'] {
  if (!file.exists) return 'missing'
  if (!expectedSha1) return 'unverified'
  return file.sha1 === expectedSha1 ? 'ok' : 'mismatch'
}

export function verifyCounts(files: readonly Pick<ImportMediaCheck, 'status'>[]): { ok: boolean; badFileCount: number; unverifiedCount: number } {
  const unverifiedCount = files.filter((f) => f.status === 'unverified').length
  const badFileCount = files.filter((f) => f.status === 'mismatch' || f.status === 'missing').length
  return { ok: files.length > 0 && badFileCount === 0 && unverifiedCount === 0, badFileCount, unverifiedCount }
}

/**
 * The package file a note belongs to. The oldest packages name it by the exporter's recording number
 * instead of its path; their files are called `<number>_<name>`, so it is known only when exactly one
 * file carries that number. Null when it can't be told.
 */
export function noteMediaPath(note: { mediaPath?: string | null; recordingId?: unknown }, mediaPaths: readonly string[]): string | null {
  if (note.mediaPath) return note.mediaPath
  if (!Number.isInteger(note.recordingId)) return null
  const matches = mediaPaths.filter((p) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1).startsWith(`${note.recordingId}_`))
  return matches.length === 1 ? matches[0] : null
}

/**
 * The exported patient a media file belongs to. A v3 package names it in `mediaPatients`, which wins;
 * an older one is matched by the patient folder in the path (`media/<patient>/…`): the slug of the
 * anonymised id when names were hidden, else of the name. Null for a file that matches no patient.
 */
export function matchImportedPatient<P extends { id: string; name: string }>(
  relativePath: string,
  manifest: { hidePatientNames: boolean; mediaPatients?: Record<string, string> },
  patients: readonly P[]
): P | null {
  const named = manifest.mediaPatients?.[relativePath]
  if (named !== undefined) return patients.find((p) => p.id === named) ?? null
  const underMedia = relativePath.startsWith('media/') || relativePath.startsWith('media\\')
  const folderSegment = underMedia ? relativePath.split(/[\\/]/)[1] : null
  return patients.find((p) => slug(manifest.hidePatientNames ? p.id : p.name) === folderSegment) ?? null
}

/** True for a JSON list of shapes, each with a string `id` and `kind` (the only drawings Import re-creates). */
export function isValidShapesJson(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text)
    return (
      Array.isArray(parsed) &&
      parsed.every((s) => !!s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' && typeof (s as { kind?: unknown }).kind === 'string')
    )
  } catch {
    return false
  }
}
