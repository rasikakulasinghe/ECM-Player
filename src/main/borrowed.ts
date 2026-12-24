import type { BorrowedRecording } from '@shared/types'
import type { Db } from './dbWrap'

// Guide §7 "A file that is not in the app yet": a file picked for compare from
// This PC is *borrowed* -- it joins the library so it can play, and when compare
// closes the user decides whether it stays (Add) or goes (Don't add). The
// registry lives in main (setting `borrowed_recordings`, JSON) so a quit or
// crash with compare open is cleaned up at the next startup under the same
// rules. Electron-free so it can be unit-tested against an in-memory sql.js db.
// Nothing here ever touches the file on disk or the thumbnail cache.

const BORROWED_SETTING = 'borrowed_recordings'

/** One borrowed recording: the row the compare chooser added, and the visit/patient that add created (null = already existed). */
export interface BorrowedEntry {
  recordingId: number
  createdVisitId: number | null
  createdPatientId: string | null
}

function isEntry(value: unknown): value is BorrowedEntry {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.recordingId === 'number' &&
    (v.createdVisitId === null || typeof v.createdVisitId === 'number') &&
    (v.createdPatientId === null || typeof v.createdPatientId === 'string')
  )
}

export function readBorrowed(db: Db): BorrowedEntry[] {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(BORROWED_SETTING) as { value: string | null } | undefined
  if (!row?.value) return []
  try {
    const parsed = JSON.parse(row.value) as unknown
    return Array.isArray(parsed) ? parsed.filter(isEntry) : []
  } catch {
    return []
  }
}

function writeBorrowed(db: Db, entries: readonly BorrowedEntry[]): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    BORROWED_SETTING,
    JSON.stringify(entries)
  )
}

function visitOf(db: Db, recordingId: number): number | null {
  const row = db.prepare('SELECT assessment_id FROM recordings WHERE id = ?').get(recordingId) as { assessment_id: number | null } | undefined
  return row?.assessment_id == null ? null : Number(row.assessment_id)
}

/**
 * Adds newly imported rows to the registry. A row added into a visit that an
 * earlier borrow created inherits that visit (and its created patient), so
 * whichever of them is released last can still remove the then-empty visit.
 */
export function registerBorrowed(db: Db, added: readonly BorrowedEntry[]): BorrowedEntry[] {
  if (added.length === 0) return []
  return db.transaction(() => {
    const entries = readBorrowed(db)
    const out: BorrowedEntry[] = []
    for (const a of added) {
      let entry = { ...a }
      if (entry.createdVisitId === null) {
        const visit = visitOf(db, entry.recordingId)
        const owner = visit === null ? undefined : entries.find((e) => e.createdVisitId === visit)
        if (owner) entry = { ...entry, createdVisitId: owner.createdVisitId, createdPatientId: owner.createdPatientId }
      }
      const i = entries.findIndex((e) => e.recordingId === entry.recordingId)
      if (i >= 0) entries[i] = entry
      else entries.push(entry)
      out.push(entry)
    }
    writeBorrowed(db, entries)
    return out
  })
}

/**
 * True only for the compare chooser's `{ borrow: true }` (exactly the boolean
 * true): guide §11 Add Videos passes nothing, and its imports must never be borrowed.
 */
export function isBorrowOption(options: unknown): boolean {
  return !!options && typeof options === 'object' && (options as { borrow?: unknown }).borrow === true
}

/**
 * Guide §7: with `{ borrow: true }`, registers the rows an import newly inserted
 * and reports them to the renderer; otherwise registers nothing (undefined).
 */
export function borrowImported(db: Db, added: readonly BorrowedEntry[], options: unknown): BorrowedRecording[] | undefined {
  if (!isBorrowOption(options)) return undefined
  return registerBorrowed(db, added).map((e) => ({ recordingId: e.recordingId, visitCreated: e.createdVisitId !== null }))
}

/** True when the recording has notes, file bookmarks, an annotation or playlist rows -- removing its row would lose them. */
export function hasSavedData(db: Db, recordingId: number): boolean {
  const checks: [string, unknown[]][] = [
    ['SELECT 1 FROM video_notes WHERE recording_id = ? LIMIT 1', [recordingId]],
    ["SELECT 1 FROM marks WHERE kind = 'file' AND ref_id = ? LIMIT 1", [String(recordingId)]],
    ['SELECT 1 FROM annotations WHERE recording_id = ? LIMIT 1', [recordingId]],
    ['SELECT 1 FROM playlist_items WHERE recording_id = ? LIMIT 1', [recordingId]]
  ]
  return checks.some(([sql, args]) => !!db.prepare(sql).get(...args))
}

/** Removes a visit (borrow-created, or whose folder is gone) once it holds no recordings. */
export function removeVisitIfEmpty(db: Db, visitId: number): void {
  if (db.prepare('SELECT 1 FROM recordings WHERE assessment_id = ? LIMIT 1').get(visitId)) return
  db.prepare('DELETE FROM assessments WHERE id = ?').run(visitId)
}

/** Removes a patient once it has no visits and no patient bookmark (a bookmark would be left dangling). */
export function removePatientIfEmpty(db: Db, patientId: string): void {
  if (db.prepare('SELECT 1 FROM assessments WHERE patient_id = ? LIMIT 1').get(patientId)) return
  if (db.prepare("SELECT 1 FROM marks WHERE kind = 'patient' AND ref_id = ? LIMIT 1").get(patientId)) return
  db.prepare('DELETE FROM patients WHERE id = ?').run(patientId)
}

export interface ReleaseResult {
  /** Library rows removed (the files on disk are untouched). */
  removed: number[]
  /** Borrowed rows kept because they have notes, bookmarks, drawings or playlist rows (now ordinary library rows). */
  kept: { recordingId: number; fileName: string }[]
}

/**
 * "Don't add": removes each borrowed row in `recordingIds` from the library
 * unless it has saved data (then it is kept and reported). Ids not in the
 * registry -- a file that was already in the library before the pick -- are
 * never touched. A visit/patient the borrow created is removed once empty.
 * Every listed id leaves the registry.
 */
export function releaseBorrowed(db: Db, recordingIds: readonly number[]): ReleaseResult {
  return db.transaction(() => {
    const entries = readBorrowed(db)
    const wanted = new Set(recordingIds)
    const removed: number[] = []
    const kept: ReleaseResult['kept'] = []
    const visits = new Set<number>()
    const patients = new Set<string>()
    for (const entry of entries) {
      if (!wanted.has(entry.recordingId)) continue
      const row = db.prepare('SELECT file_name FROM recordings WHERE id = ?').get(entry.recordingId) as { file_name: string } | undefined
      if (row) {
        if (hasSavedData(db, entry.recordingId)) {
          kept.push({ recordingId: entry.recordingId, fileName: row.file_name })
          continue
        }
        db.prepare('DELETE FROM recordings WHERE id = ?').run(entry.recordingId)
        removed.push(entry.recordingId)
      }
      if (entry.createdVisitId !== null) visits.add(entry.createdVisitId)
      if (entry.createdPatientId !== null) patients.add(entry.createdPatientId)
    }
    for (const v of visits) removeVisitIfEmpty(db, v)
    for (const p of patients) removePatientIfEmpty(db, p)
    writeBorrowed(
      db,
      entries.filter((e) => !wanted.has(e.recordingId))
    )
    return { removed, kept }
  })
}

/** Startup housekeeping: releases everything a quit or crash left borrowed. */
export function releaseAllBorrowed(db: Db): ReleaseResult {
  const ids = readBorrowed(db).map((e) => e.recordingId)
  return ids.length ? releaseBorrowed(db, ids) : { removed: [], kept: [] }
}

export interface KeepRequest {
  recordingId: number
  /** The patient to file it under; null/undefined keeps it where it is. */
  patientId?: string | null
}

export interface KeepResult {
  /** Rows whose visit moved to the requested patient. */
  moved: number[]
  /** Rows that asked for another patient but had to stay (their visit pre-existed or holds non-borrowed files). */
  stayed: number[]
}

/**
 * "Add": the borrowed row stays in the library and leaves the registry. Moving
 * it to another patient rewrites its folder visit's patient, so that is only
 * done when the borrow created the visit and every recording in it is
 * borrowed; otherwise it stays with the patient its folder already belongs to.
 * A borrow-created patient left empty by a move is removed. A moved visit is marked as filed by the user,
 * so the next scan of its folder leaves it there (N5).
 */
export function keepBorrowed(db: Db, requests: readonly KeepRequest[]): KeepResult {
  return db.transaction(() => {
    let entries = readBorrowed(db)
    // Snapshot before any entry leaves the registry, so a sibling kept earlier in this call still counts as borrowed.
    const borrowedIds = new Set(entries.map((e) => e.recordingId))
    // Visits already settled by an earlier request in this call, and the patient they ended under.
    const settledVisits = new Map<number, string>()
    const movedVisits = new Set<number>()
    const moved: number[] = []
    const stayed: number[] = []
    for (const req of requests) {
      const entry = entries.find((e) => e.recordingId === req.recordingId)
      if (!entry) continue
      const visit = visitOf(db, entry.recordingId)
      if (req.patientId && visit !== null) {
        const settled = settledVisits.get(visit)
        const current = db.prepare('SELECT patient_id FROM assessments WHERE id = ?').get(visit) as { patient_id: string } | undefined
        if (settled !== undefined) {
          // One folder visit can sit under only one patient: the first request for it wins.
          if (settled !== req.patientId) stayed.push(entry.recordingId)
          else if (movedVisits.has(visit)) moved.push(entry.recordingId)
        } else if (current && current.patient_id !== req.patientId) {
          const inVisit = db.prepare('SELECT id FROM recordings WHERE assessment_id = ?').all(visit) as { id: number }[]
          const patientExists = !!db.prepare('SELECT 1 FROM patients WHERE id = ?').get(req.patientId)
          if (patientExists && entry.createdVisitId === visit && inVisit.every((r) => borrowedIds.has(Number(r.id)))) {
            db.prepare('UPDATE assessments SET patient_id = ?, patient_by_user = 1 WHERE id = ?').run(req.patientId, visit)
            moved.push(entry.recordingId)
            settledVisits.set(visit, req.patientId)
            movedVisits.add(visit)
            if (entry.createdPatientId !== null && entry.createdPatientId === current.patient_id) removePatientIfEmpty(db, current.patient_id)
          } else {
            stayed.push(entry.recordingId)
            settledVisits.set(visit, current.patient_id)
          }
        } else if (current) {
          settledVisits.set(visit, current.patient_id)
        }
      }
      entries = entries.filter((e) => e.recordingId !== req.recordingId)
    }
    writeBorrowed(db, entries)
    return { moved, stayed }
  })
}
