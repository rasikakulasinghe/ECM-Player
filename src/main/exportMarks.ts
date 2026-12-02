import type { Db } from './dbWrap'

// Electron-free queries behind Export's notes and bookmarks (BUG-REVIEW V-15, A-26/E-36), so they can be tested on sql.js.

export interface NoteRow {
  recording_id: number
  frame: number
  note: string
}
export interface FileMarkRow {
  ref_id: string
  note: string
}
export interface PatientMarkRow {
  ref_id: string
  note: string
}

const marks = (n: number): string => Array.from({ length: n }, () => '?').join(',')

/** Every video note of the given recordings, whatever its text (an empty note still marks a moment). */
export function exportVideoNotes(db: Db, recordingIds: readonly number[]): NoteRow[] {
  if (recordingIds.length === 0) return []
  return db.prepare(`SELECT recording_id, frame, note FROM video_notes WHERE recording_id IN (${marks(recordingIds.length)})`).all(...recordingIds) as NoteRow[]
}

/** Every file bookmark of the given recordings, whatever its note (an empty note is the default). */
export function exportFileMarks(db: Db, recordingIds: readonly number[]): FileMarkRow[] {
  if (recordingIds.length === 0) return []
  return db
    .prepare(`SELECT ref_id, note FROM marks WHERE kind = 'file' AND ref_id IN (${marks(recordingIds.length)})`)
    .all(...recordingIds.map(String)) as FileMarkRow[]
}

/** Every patient bookmark of the given (real) patient ids. */
export function exportPatientMarks(db: Db, patientIds: readonly string[]): PatientMarkRow[] {
  if (patientIds.length === 0) return []
  return db
    .prepare(`SELECT ref_id, note FROM marks WHERE kind = 'patient' AND ref_id IN (${marks(patientIds.length)})`)
    .all(...patientIds) as PatientMarkRow[]
}
