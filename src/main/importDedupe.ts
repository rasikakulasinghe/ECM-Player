import type { ImportedPackageStatus } from '@shared/types'
import type { Db } from './dbWrap'
import { recordingRowByPath } from './recordingRows'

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

/**
 * The playlist row for `recordingId` directly under `parentGroupId` (null = top level), or null.
 * With `maxId`, only rows whose id is at most `maxId` count (rows that existed before some point);
 * rows in `exclude` are skipped (already paired with an earlier exported item).
 */
export function findPlaylistRecording(
  db: Db,
  playlistId: number,
  parentGroupId: number | null,
  recordingId: number,
  maxId: number = Number.MAX_SAFE_INTEGER,
  exclude?: ReadonlySet<number>
): number | null {
  const rows = db
    .prepare(
      "SELECT id FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ? AND kind = 'recording' AND recording_id = ? AND id <= ? ORDER BY position, id"
    )
    .all(playlistId, parentGroupId, recordingId, maxId) as { id: number }[]
  return firstNotExcluded(rows, exclude)
}

function firstNotExcluded(rows: { id: number }[], exclude: ReadonlySet<number> | undefined): number | null {
  for (const r of rows) {
    const id = Number(r.id)
    if (!exclude?.has(id)) return id
  }
  return null
}

/** The group named `name` directly under `parentGroupId` (null = top level), or null. `maxId`/`exclude` as in `findPlaylistRecording`. */
export function findGroup(
  db: Db,
  playlistId: number,
  parentGroupId: number | null,
  name: string,
  maxId: number = Number.MAX_SAFE_INTEGER,
  exclude?: ReadonlySet<number>
): number | null {
  const rows = db
    .prepare(
      "SELECT id FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ? AND kind = 'group' AND name = ? AND id <= ? ORDER BY position, id"
    )
    .all(playlistId, parentGroupId, name, maxId) as { id: number }[]
  return firstNotExcluded(rows, exclude)
}

/** An exported playlist item, as far as `mergeExportedItems` needs it. */
export interface MergeItem {
  kind: 'recording' | 'group' | 'linked_folder'
  name?: string | null
  mediaPath?: string
  children?: MergeItem[]
}

export interface MergeDeps {
  /** The local recording id for an exported media path, or undefined when it wasn't imported. */
  recordingIdFor: (mediaPath: string) => number | undefined
  addRecording: (playlistId: number, recordingId: number, parentGroupId: number | null) => void
  /** Adds a group and returns its new row id. */
  addGroup: (playlistId: number, parentGroupId: number | null, name: string) => number
  /**
   * True when the target playlist existed before this import (the Merge choice): a recording
   * or same-name group already under the same parent is then skipped or reused. False for a
   * new or Keep-both playlist, which recreates the export exactly, duplicates included.
   */
  merge: boolean
}

/**
 * Writes an exported playlist tree into `playlistId` (guide §15). When merging, it
 * dedupes only against rows that existed before this call: rows the call creates
 * itself are never reused, so duplicates inside the export (two sibling groups both
 * named "Group", the same recording twice) survive. Each pre-existing row is matched
 * at most once, so the nth exported duplicate pairs with the nth local one, by position. A linked_folder item
 * becomes a group of its children (the source folder belongs to the exporter's machine).
 */
export function mergeExportedItems(db: Db, playlistId: number, items: MergeItem[], deps: MergeDeps): void {
  // playlist_items.id is AUTOINCREMENT, so every row created from here on has a larger id.
  const maxRow = db.prepare('SELECT max(id) AS m FROM playlist_items').get() as { m: number | null } | undefined
  const existedUpTo = Number(maxRow?.m ?? 0)
  const matched = new Set<number>()

  function walk(parentGroupId: number | null, list: MergeItem[]): void {
    for (const item of list) {
      if (item.kind === 'recording' && item.mediaPath) {
        const recordingId = deps.recordingIdFor(item.mediaPath)
        if (!recordingId) continue
        const existing = deps.merge ? findPlaylistRecording(db, playlistId, parentGroupId, recordingId, existedUpTo, matched) : null
        if (existing !== null) {
          matched.add(existing)
          continue
        }
        deps.addRecording(playlistId, recordingId, parentGroupId)
      } else if (item.kind === 'group' || item.kind === 'linked_folder') {
        // A linked folder is recreated as a plain group of its exported children: the folder itself
        // belongs to the exporter's machine, but what it listed is in the package (E-29).
        const name = item.name ?? (item.kind === 'group' ? 'Group' : 'Folder')
        const reused = deps.merge ? findGroup(db, playlistId, parentGroupId, name, existedUpTo, matched) : null
        if (reused !== null) matched.add(reused)
        walk(reused ?? deps.addGroup(playlistId, parentGroupId, name), item.children ?? [])
      }
    }
  }
  walk(null, items)
}

/** Whether `recordingId` already has a drawing; a re-import never overwrites one (local edits win). */
export function hasAnnotation(db: Db, recordingId: number): boolean {
  return !!db.prepare('SELECT 1 FROM annotations WHERE recording_id = ? LIMIT 1').get(recordingId)
}

/**
 * The library's own copy at `destPath` when it must not be replaced: a picture with a drawing may have been
 * saved again here since the last import, so its pixels belong to the drawing kept in the library (N1).
 * Returns its path as the library stores it, or null when the package's file may be copied there.
 */
export function localPictureToKeep(db: Db, destPath: string, exists: (path: string) => boolean, platform: string = process.platform): string | null {
  const row = recordingRowByPath(db, destPath, platform) as { id: number; file_path: string } | undefined
  return row && hasAnnotation(db, Number(row.id)) && exists(row.file_path) ? row.file_path : null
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

/**
 * Re-importing a teaching set that was already imported (a new export id, so a new copy folder) should reuse
 * the earlier imported file instead of copying every video again. Among `candidates` (library file paths with
 * the right name), the first one under `_media/<relative path>` whose SHA-1 equals the package checksum wins;
 * null when there is none. `sha1` may reject (a file that vanished): that candidate is skipped.
 */
export async function pickReusableCopy(
  candidates: readonly string[],
  relativeMediaPath: string,
  expectedSha1: string | undefined,
  sha1: (path: string) => Promise<string>,
  exists: (path: string) => boolean
): Promise<string | null> {
  if (!expectedSha1) return null
  const norm = (p: string): string => p.replace(/\\/g, '/').toLowerCase()
  const suffix = `/_media/${norm(relativeMediaPath.replace(/^media[\\/]/, ''))}`
  for (const candidate of candidates) {
    if (!norm(candidate).endsWith(suffix) || !exists(candidate)) continue
    try {
      if ((await sha1(candidate)) === expectedSha1) return candidate
    } catch {
      // Unreadable: try the next one.
    }
  }
  return null
}

/** The library's own copy of a package file (`pickReusableCopy`), whatever import brought it here. */
export function findReusableCopy(
  db: Db,
  relativeMediaPath: string,
  expectedSha1: string | undefined,
  sha1: (path: string) => Promise<string>,
  exists: (path: string) => boolean
): Promise<string | null> {
  const name = relativeMediaPath.split(/[\\/]/).pop() ?? ''
  const rows = db.prepare('SELECT file_path FROM recordings WHERE file_name = ?').all(name) as { file_path: string }[]
  return pickReusableCopy(rows.map((r) => r.file_path), relativeMediaPath, expectedSha1, sha1, exists)
}

/** The earlier import of this export id, if any (a re-import is allowed; the dialog just says so). */
export function findPreviousImport(list: readonly ImportedPackageStatus[], exportId: string): ImportedPackageStatus | undefined {
  return list.find((p) => p.id === exportId)
}

/** The fields of a probed recording that `upsertImportedRecording` writes. */
export interface ImportedRecordingFields {
  destPath: string
  fileName: string
  kind: 'video' | 'image'
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  thumbPath: string | null
  /** An earlier import's copy was reused: its row keeps the visit it already has. */
  reusedEarlierCopy?: boolean
}

/** Upserts the recording row for `f.destPath`; `added` is false when that file was already in the library (a re-import). */
export function upsertImportedRecording(db: Db, destAssessmentId: number, f: ImportedRecordingFields): { id: number; added: boolean } {
  const before = db.prepare('SELECT id FROM recordings WHERE file_path = ?').get(f.destPath) as { id: number } | undefined
  // A copy reused from an earlier import stays in the visit it is already in.
  if (before && f.reusedEarlierCopy) return { id: before.id, added: false }
  const info = db
    .prepare(
      `INSERT INTO recordings (assessment_id, file_path, file_name, kind, captured_at, fps, frame_count, duration, codec, thumb_path)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
       ON CONFLICT(file_path) DO UPDATE SET assessment_id = excluded.assessment_id, missing = NULL`
    )
    .run(destAssessmentId, f.destPath, f.fileName, f.kind, f.fps, f.frameCount, f.duration, f.codec, f.thumbPath)
  const row = db.prepare('SELECT id FROM recordings WHERE file_path = ?').get(f.destPath) as { id: number } | undefined
  return { id: row?.id ?? Number(info.lastInsertRowid), added: !before }
}
