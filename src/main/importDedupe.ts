import type { ImportedPackageStatus } from '@shared/types'
import type { Db } from './dbWrap'

// Electron-free dedupe rules for re-importing a package (guide §15 "Merge (add
// only the new items)"). Every key is exact equality; none of these dedupe
// across different recordings, so a copy to another folder still adds rows.

/** Adds a note unless `(recording_id, frame, note)` already exists. Returns whether a row was added. */
export function insertNoteIfNew(db: Db, recordingId: number, frame: number, note: string, createdAt: string): boolean {
  const existing = db
    .prepare('SELECT 1 FROM video_notes WHERE recording_id = ? AND frame = ? AND note = ? LIMIT 1')
    .get(recordingId, frame, note)
  if (existing) return false
  db.prepare('INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, ?, ?, ?)').run(recordingId, frame, note, createdAt)
  return true
}

/** Adds a file bookmark unless `(kind='file', ref_id, note)` already exists. Returns whether a row was added. */
export function insertFileMarkIfNew(db: Db, recordingId: number, note: string, createdAt: string): boolean {
  return insertMarkIfNew(db, 'file', String(recordingId), note, createdAt)
}

/** Adds a patient bookmark unless `(kind='patient', ref_id, note)` already exists. Returns whether a row was added. */
export function insertPatientMarkIfNew(db: Db, patientId: string, note: string, createdAt: string): boolean {
  return insertMarkIfNew(db, 'patient', patientId, note, createdAt)
}

function insertMarkIfNew(db: Db, kind: 'file' | 'patient', refId: string, note: string, createdAt: string): boolean {
  const existing = db.prepare('SELECT 1 FROM marks WHERE kind = ? AND ref_id = ? AND note = ? LIMIT 1').get(kind, refId, note)
  if (existing) return false
  db.prepare('INSERT INTO marks (kind, ref_id, note, created_at) VALUES (?, ?, ?, ?)').run(kind, refId, note, createdAt)
  return true
}

/** The playlist row for `recordingId` directly under `parentGroupId` (null = top level), or null. */
export function findPlaylistRecording(db: Db, playlistId: number, parentGroupId: number | null, recordingId: number): number | null {
  const row = db
    .prepare(
      "SELECT id FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ? AND kind = 'recording' AND recording_id = ? ORDER BY position LIMIT 1"
    )
    .get(playlistId, parentGroupId, recordingId) as { id: number } | undefined
  return row ? Number(row.id) : null
}

/** The group named `name` directly under `parentGroupId` (null = top level), or null. */
export function findGroup(db: Db, playlistId: number, parentGroupId: number | null, name: string): number | null {
  const row = db
    .prepare(
      "SELECT id FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ? AND kind = 'group' AND name = ? ORDER BY position LIMIT 1"
    )
    .get(playlistId, parentGroupId, name) as { id: number } | undefined
  return row ? Number(row.id) : null
}

/** Replaces the entry with `entry.id`, or appends it. Never mutates `list`. */
export function upsertImportedPackage(list: ImportedPackageStatus[], entry: ImportedPackageStatus): ImportedPackageStatus[] {
  let replaced = false
  const next: ImportedPackageStatus[] = []
  for (const p of list) {
    if (p.id !== entry.id) next.push(p)
    else if (!replaced) {
      next.push(entry)
      replaced = true
    }
    // A second entry for the same id (left by an older build) is dropped.
  }
  if (!replaced) next.push(entry)
  return next
}

/** The stored `imported_packages` list; `[]` for a missing, corrupt or non-array value. */
export function parseImportedPackages(raw: string | null | undefined): ImportedPackageStatus[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((p): p is ImportedPackageStatus => !!p && typeof p === 'object' && typeof (p as { id?: unknown }).id === 'string')
  } catch {
    return []
  }
}
