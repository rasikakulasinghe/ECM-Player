import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { keepBorrowed, registerBorrowed } from './borrowed'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { recordingRowByPath, storedScanPath, UPSERT_SCANNED_RECORDING, writeScannedFolder, type ScannedFile } from './recordingRows'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

function library(): Db {
  const raw = new SQL.Database()
  createTables(raw)
  const db = wrap(raw, () => {})
  migrate(raw, db)
  return db
}

const all = (db: Db): unknown[] => db.prepare('SELECT file_path, fps, frame_count, duration, codec, thumb_path FROM recordings').all()
const scanned = (db: Db, path: string, probed: [number, number, number, string, string] | [null, null, null, null, null]): void => {
  db.prepare(UPSERT_SCANNED_RECORDING).run(null, path, 'a.mp4', 'video', null, ...probed)
}

describe('rescanning a known file', () => {
  it('keeps what is stored when the rescan did not probe it, and takes new values when it did', () => {
    const db = library()
    scanned(db, 'C:/v/a.mp4', [25, 50, 2, 'h264', 'C:/t/1.jpg'])
    scanned(db, 'C:/v/a.mp4', [null, null, null, null, null])
    expect(all(db)).toEqual([{ file_path: 'C:/v/a.mp4', fps: 25, frame_count: 50, duration: 2, codec: 'h264', thumb_path: 'C:/t/1.jpg' }])
    scanned(db, 'C:/v/a.mp4', [30, 90, 3, 'vp9', 'C:/t/2.jpg'])
    expect(all(db)).toEqual([{ file_path: 'C:/v/a.mp4', fps: 30, frame_count: 90, duration: 3, codec: 'vp9', thumb_path: 'C:/t/2.jpg' }])
  })

  it('adds no second row for a path that differs only in case (CR-50)', () => {
    const db = library()
    scanned(db, 'C:/v/a.mp4', [25, 50, 2, 'h264', 'C:/t/1.jpg'])
    const found = recordingRowByPath(db, 'C:/V/A.MP4', 'win32') as { file_path: string }
    scanned(db, found.file_path, [null, null, null, null, null])
    expect(all(db)).toHaveLength(1)
    expect(recordingRowByPath(db, 'C:/V/A.MP4', 'linux')).toBeUndefined()
  })
})

describe('writeScannedFolder (T4)', () => {
  const file = (filePath: string): ScannedFile => ({ filePath, fileName: 'a.mp4', kind: 'video', capturedAt: null, fps: 25, frameCount: 50, duration: 2, codec: 'h264', thumbPath: null })
  const visit = { folderPath: 'C:/v', folderName: 'v', date: null, sourceFolder: 'C:/' }

  it('writes the patient, the visit and its files', () => {
    const db = library()
    writeScannedFolder(db, { id: 'p1', name: 'Jane', alreadyWritten: false }, visit, [file('C:/v/a.mp4')])
    expect(db.prepare('SELECT id, name FROM patients').all()).toEqual([{ id: 'p1', name: 'Jane' }])
    expect(db.prepare('SELECT file_path FROM recordings').all()).toEqual([{ file_path: 'C:/v/a.mp4' }])
  })

  it('stores a case-variant path under the row already there, so a rescan adds no second row (CR-50)', () => {
    const db = library()
    writeScannedFolder(db, { id: 'p1', name: 'Jane', alreadyWritten: false }, visit, [file('C:/v/a.mp4')])
    const stored = storedScanPath(db, 'C:/V/A.MP4', 'win32')
    expect(stored).toBe('C:/v/a.mp4')
    writeScannedFolder(db, { id: 'p1', name: 'Jane', alreadyWritten: true }, visit, [file(stored)])
    expect(all(db)).toHaveLength(1)
    expect(storedScanPath(db, 'C:/V/A.MP4', 'linux')).toBe('C:/V/A.MP4')
  })

  it('records the source the visit was found in, also on a visit added before (M1)', () => {
    const db = library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('p1', 'Jane')").run()
    db.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('p1', 'C:/v', 'v')").run()
    writeScannedFolder(db, { id: 'p1', name: 'Jane', alreadyWritten: false }, visit, [])
    expect(db.prepare('SELECT source_folder FROM assessments').all()).toEqual([{ source_folder: 'C:/' }])
  })

  it('leaves the patient alone when this scan already wrote it', () => {
    const db = library()
    writeScannedFolder(db, { id: 'p1', name: 'Jane', alreadyWritten: false }, visit, [])
    writeScannedFolder(db, { id: 'p1', name: 'Other', alreadyWritten: true }, { ...visit, folderPath: 'C:/w' }, [])
    expect(db.prepare('SELECT name FROM patients').all()).toEqual([{ name: 'Jane' }])
  })

  it('a visit kept under another patient in compare stays there after a rescan, and its folder patient is not created (N5)', () => {
    const db = library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('A', 'Ann'), ('B', 'Bo')").run()
    const visitId = db.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('A', 'C:/v', 'v')").run().lastInsertRowid
    const recordingId = db.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (?, 'C:/v/a.mp4', 'a.mp4', 'video')").run(visitId).lastInsertRowid
    registerBorrowed(db, [{ recordingId, createdVisitId: visitId, createdPatientId: 'A' }])
    expect(keepBorrowed(db, [{ recordingId, patientId: 'B' }]).moved).toEqual([recordingId])

    const scan = { id: 'A', name: 'Ann', alreadyWritten: false }
    expect(writeScannedFolder(db, scan, visit, [file('C:/v/a.mp4')])).toEqual({ patientId: 'B', patientWritten: false })
    expect(db.prepare('SELECT patient_id, source_folder FROM assessments').all()).toEqual([{ patient_id: 'B', source_folder: 'C:/' }])
    expect(db.prepare('SELECT id FROM patients').all()).toEqual([{ id: 'B' }])
    // Another folder of patient A in the same scan still creates them.
    expect(writeScannedFolder(db, scan, { ...visit, folderPath: 'C:/w' }, [])).toEqual({ patientId: 'A', patientWritten: true })
    expect(db.prepare('SELECT id FROM patients ORDER BY id').all()).toEqual([{ id: 'A' }, { id: 'B' }])
  })

  it('a visit nobody moved still follows its folder name', () => {
    const db = library()
    writeScannedFolder(db, { id: 'p1', name: 'Jane', alreadyWritten: false }, visit, [])
    writeScannedFolder(db, { id: 'p2', name: 'June', alreadyWritten: false }, visit, [])
    expect(db.prepare('SELECT patient_id FROM assessments').all()).toEqual([{ patient_id: 'p2' }])
  })
})
