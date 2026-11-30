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

function invalidItems(items: unknown, where: string): string | null {
  if (!Array.isArray(items)) return `${where}: items is not a list`
  for (const item of items) {
    if (!isObject(item) || typeof item.kind !== 'string') return `${where}: an item has no kind`
    if (item.name !== undefined && item.name !== null && typeof item.name !== 'string') return `${where}: an item name is not text`
    if (!isOptionalMediaPath(item.mediaPath)) return `${where}: an item mediaPath is not text`
    if (item.children !== undefined) {
      const nested = invalidItems(item.children, where)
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
  for (const p of patients) {
    if (!isObject(p) || typeof p.id !== 'string' || typeof p.name !== 'string') return 'patients.json has a patient without a text id and name'
  }

  for (const playlist of playlists) {
    if (playlist === null) continue
    if (!isObject(playlist) || typeof playlist.name !== 'string') return 'a playlist file has no name'
    const bad = invalidItems(playlist.items, `playlist "${playlist.name}"`)
    if (bad) return bad
  }

  if (!Array.isArray(notes)) return 'notes.json is not a list'
  for (const n of notes) {
    if (!isObject(n) || !isOptionalMediaPath(n.mediaPath) || typeof n.frame !== 'number' || !Number.isFinite(n.frame) || typeof n.note !== 'string') {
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
