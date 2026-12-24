import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { keepBorrowed, registerBorrowed } from './borrowed'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { type ScannedFile, UPSERT_SCANNED_RECORDING, listedRecordingCheck, recordingRowByPath, storedScanPath, writeCaptureRow, writeConvertedRow, writeScannedFolder } from './recordingRows'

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

describe('rescanning a visit folder', () => {
  const file = (filePath: string): ScannedFile => ({ filePath, fileName: 'a.mp4', kind: 'video', capturedAt: null, fps: null, frameCount: null, duration: null, codec: null, thumbPath: null })
  const visit = (folderPath: string): Parameters<typeof writeScannedFolder>[2] => ({ folderPath, folderName: 'v', date: null, sourceFolder: 'C:\\' })
  const patient = { id: 'p1', name: 'Jane', alreadyWritten: false }

  it('finds the visit again under another letter case on Windows, keeping its path and chosen patient (N8)', () => {
    const db = library()
    writeScannedFolder(db, patient, visit('C:\\Visit'), [file('C:\\Visit\\a.mp4')], 'win32')
    db.prepare("INSERT INTO patients (id, name) VALUES ('B', 'Other')").run()
    db.prepare("UPDATE assessments SET patient_id = 'B', patient_by_user = 1").run()
    writeScannedFolder(db, patient, visit('C:\\VISIT'), [file('C:\\Visit\\a.mp4')], 'win32')
    expect(db.prepare('SELECT folder_path, patient_id FROM assessments').all()).toEqual([{ folder_path: 'C:\\Visit', patient_id: 'B' }])
    writeScannedFolder(db, patient, visit('C:\\VISIT'), [], 'linux')
    expect(db.prepare('SELECT id FROM assessments').all()).toHaveLength(2)
  })

  it('of two visits an earlier version made, uses the one the user filed, and removes only an empty one', () => {
    const db = library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('p1', 'Jane'), ('B', 'Other')").run()
    db.prepare("INSERT INTO assessments (id, patient_id, folder_path, raw_folder_name, patient_by_user) VALUES (1, 'p1', 'C:\\Visit', 'v', NULL), (2, 'B', 'C:\\VISIT', 'v', 1), (3, 'p1', 'C:\\visit', 'v', NULL)").run()
    db.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (1, 'C:\\Visit\\a.mp4', 'a.mp4', 'video')").run()
    expect(writeScannedFolder(db, patient, visit('C:\\Visit'), [], 'win32').patientId).toBe('B')
    expect(db.prepare('SELECT id, patient_id FROM assessments ORDER BY id').all()).toEqual([
      { id: 1, patient_id: 'p1' },
      { id: 2, patient_id: 'B' }
    ])
  })

  it('keeps the visit a file is in, and fills one that has none (NT7)', () => {
    const db = library()
    writeScannedFolder(db, patient, visit('C:\\one'), [file('C:\\one\\a.mp4')])
    db.prepare("INSERT INTO recordings (file_path, file_name, kind) VALUES ('C:\\two\\b.mp4', 'b.mp4', 'video')").run()
    writeScannedFolder(db, patient, visit('C:\\two'), [file('C:\\one\\a.mp4'), file('C:\\two\\b.mp4')])
    expect(db.prepare('SELECT file_path, assessment_id FROM recordings ORDER BY file_path').all()).toEqual([
      { file_path: 'C:\\one\\a.mp4', assessment_id: 1 },
      { file_path: 'C:\\two\\b.mp4', assessment_id: 2 }
    ])
  })

  it('writes nothing when a later file fails (NT8)', () => {
    const db = library()
    const bad = { ...file('C:\\one\\b.mp4'), kind: 'sound' as 'video' }
    expect(() => writeScannedFolder(db, patient, visit('C:\\one'), [file('C:\\one\\a.mp4'), bad])).toThrow()
    for (const table of ['patients', 'assessments', 'recordings']) expect(db.prepare(`SELECT * FROM ${table}`).all(), table).toEqual([])
  })
})

describe('writing a file the app made over a missing row (NT6)', () => {
  const withMissing = (): Db => {
    const db = library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('p1', 'Jane')").run()
    db.prepare("INSERT INTO assessments (id, patient_id, folder_path, raw_folder_name) VALUES (1, 'p1', 'C:\\v', 'v')").run()
    db.prepare("INSERT INTO recordings (id, file_path, file_name, kind, missing) VALUES (5, 'C:\\v\\Out.png', 'Out.png', 'image', 'kept')").run()
    return db
  }
  const own = { assessmentId: 1, filePath: 'c:\\V\\out.png', fileName: 'out.png', thumbPath: null }
  const stored = (db: Db): unknown => db.prepare('SELECT id, assessment_id, source, missing FROM recordings').all()

  it('uses the row again and shows it', () => {
    const captured = withMissing()
    writeCaptureRow(captured, { ...own, studyType: null, capturedAt: 't' }, 'win32')
    expect(stored(captured)).toEqual([{ id: 5, assessment_id: 1, source: 'capture', missing: null }])
    const converted = withMissing()
    writeConvertedRow(converted, { ...own, kind: 'image', source: 'converted', fps: null, frameCount: null, duration: null, codec: null }, 'win32')
    expect(stored(converted)).toEqual([{ id: 5, assessment_id: 1, source: 'converted', missing: null }])
  })
  it('makes a new row otherwise', () => {
    const db = library()
    writeCaptureRow(db, { ...own, assessmentId: null, studyType: 'ECHO', capturedAt: 't' }, 'win32')
    writeConvertedRow(db, { ...own, assessmentId: null, filePath: 'C:\\b.mp4', kind: 'video', source: 'converted', fps: 25, frameCount: 5, duration: 1, codec: 'h264' }, 'win32')
    expect(db.prepare('SELECT kind, study_type, source, fps FROM recordings ORDER BY id').all()).toEqual([
      { kind: 'image', study_type: 'ECHO', source: 'capture', fps: null },
      { kind: 'video', study_type: null, source: 'converted', fps: 25 }
    ])
  })
})

describe('listedRecordingCheck (N24)', () => {
  it('is true only for a recording the patient list shows', () => {
    const db = library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('p1', 'Jane')").run()
    db.prepare("INSERT INTO assessments (id, patient_id, folder_path, raw_folder_name, source_folder) VALUES (1, 'p1', 'C:\\S\\v', 'v', 'C:\\S'), (2, 'p1', 'D:\\Gone\\v', 'v', 'D:\\Gone'), (3, 'p1', 'E:\\i', 'i', NULL)").run()
    for (const [visit, path, missing] of [[1, 'shown', null], [1, 'missing', 'kept'], [2, 'removed', null], [3, 'imported', null], [null, 'linked', null]]) {
      db.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind, missing) VALUES (?, ?, 'f', 'video', ?)").run(visit, `C:\\${path}.mp4`, missing)
    }
    const listed = listedRecordingCheck(db, ['c:\\s'], 'win32')
    const all = ['shown', 'missing', 'removed', 'imported', 'linked', 'unknown']
    expect(all.filter((name) => listed(`c:/${name.toUpperCase()}.mp4`))).toEqual(['shown', 'imported'])
  })
})
