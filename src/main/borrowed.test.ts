import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { wrap, type Db } from './dbWrap'
import { borrowImported, isBorrowOption, keepBorrowed, readBorrowed, registerBorrowed, releaseAllBorrowed, releaseBorrowed, type BorrowedEntry } from './borrowed'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

let db: Db

beforeEach(() => {
  const raw = new SQL.Database()
  raw.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE patients (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE assessments (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE, folder_path TEXT NOT NULL UNIQUE, raw_folder_name TEXT NOT NULL, date TEXT, patient_by_user INTEGER);
    CREATE TABLE recordings (id INTEGER PRIMARY KEY AUTOINCREMENT, assessment_id INTEGER REFERENCES assessments(id) ON DELETE CASCADE, file_path TEXT NOT NULL UNIQUE, file_name TEXT NOT NULL);
    CREATE TABLE video_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, recording_id INTEGER NOT NULL REFERENCES recordings(id) ON DELETE CASCADE, frame INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE TABLE marks (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ref_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE TABLE annotations (id INTEGER PRIMARY KEY AUTOINCREMENT, recording_id INTEGER NOT NULL UNIQUE REFERENCES recordings(id) ON DELETE CASCADE, base_path TEXT NOT NULL);
    CREATE TABLE playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE playlist_items (id INTEGER PRIMARY KEY AUTOINCREMENT, playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE, parent_group_id INTEGER, position INTEGER NOT NULL, kind TEXT NOT NULL, recording_id INTEGER REFERENCES recordings(id) ON DELETE CASCADE, name TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  `)
  db = wrap(raw, () => {})
})

function patient(id: string): void {
  db.prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(id, `Name ${id}`)
}
function visit(patientId: string, folder: string): number {
  return db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES (?, ?, ?)').run(patientId, folder, folder).lastInsertRowid
}
function recording(visitId: number, path: string): number {
  return db.prepare('INSERT INTO recordings (assessment_id, file_path, file_name) VALUES (?, ?, ?)').run(visitId, path, path.split('/').pop()).lastInsertRowid
}
function exists(table: string, id: number | string): boolean {
  return !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)
}
function visitPatient(visitId: number): string {
  return (db.prepare('SELECT patient_id FROM assessments WHERE id = ?').get(visitId) as { patient_id: string }).patient_id
}

/** A borrowed file in a folder the borrow created, under a patient the borrow created. */
function borrowNew(patientId = 'unassigned', folder = '/pc/a'): { rec: number; v: number; entry: BorrowedEntry } {
  patient(patientId)
  const v = visit(patientId, folder)
  const rec = recording(v, `${folder}/x.mp4`)
  const entry = { recordingId: rec, createdVisitId: v, createdPatientId: patientId }
  registerBorrowed(db, [entry])
  return { rec, v, entry }
}

describe('registry', () => {
  it('persists entries and survives a corrupt setting', () => {
    const { rec } = borrowNew()
    expect(readBorrowed(db).map((e) => e.recordingId)).toEqual([rec])
    db.prepare("UPDATE settings SET value = 'nope' WHERE key = 'borrowed_recordings'").run()
    expect(readBorrowed(db)).toEqual([])
  })

  it('a later add into a borrow-created visit inherits that visit and patient', () => {
    const { v } = borrowNew('P1', '/pc/a')
    const rec2 = recording(v, '/pc/a/y.mp4')
    const [e] = registerBorrowed(db, [{ recordingId: rec2, createdVisitId: null, createdPatientId: null }])
    expect(e).toEqual({ recordingId: rec2, createdVisitId: v, createdPatientId: 'P1' })
  })
})

describe('releaseBorrowed (Don’t add)', () => {
  it('removes the row and its now-empty created visit and patient', () => {
    const { rec, v } = borrowNew()
    expect(releaseBorrowed(db, [rec])).toEqual({ removed: [rec], kept: [] })
    expect(exists('recordings', rec)).toBe(false)
    expect(exists('assessments', v)).toBe(false)
    expect(exists('patients', 'unassigned')).toBe(false)
    expect(readBorrowed(db)).toEqual([])
  })

  it('keeps a row that has a note, bookmark, drawing or playlist row', () => {
    const cases: [string, (rec: number) => void][] = [
      ['note', (r) => db.prepare("INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, 1, 'n', 't')").run(r)],
      ['bookmark', (r) => db.prepare("INSERT INTO marks (kind, ref_id, note, created_at) VALUES ('file', ?, '', 't')").run(String(r))],
      ['drawing', (r) => db.prepare("INSERT INTO annotations (recording_id, base_path) VALUES (?, 'b')").run(r)],
      [
        'playlist',
        (r) => {
          const pl = db.prepare("INSERT INTO playlists (name, created_at) VALUES ('L', 't')").run().lastInsertRowid
          db.prepare("INSERT INTO playlist_items (playlist_id, position, kind, recording_id) VALUES (?, 0, 'recording', ?)").run(pl, r)
        }
      ]
    ]
    cases.forEach(([, addData], i) => {
      const { rec, v } = borrowNew(`P${i}`, `/pc/${i}`)
      addData(rec)
      const result = releaseBorrowed(db, [rec])
      expect(result.removed).toEqual([])
      expect(result.kept).toEqual([{ recordingId: rec, fileName: 'x.mp4' }])
      expect(exists('recordings', rec)).toBe(true)
      expect(exists('assessments', v)).toBe(true)
      expect(readBorrowed(db).some((e) => e.recordingId === rec)).toBe(false)
    })
  })

  it('never touches a recording that is not in the registry (already in the library before the pick)', () => {
    patient('P')
    const rec = recording(visit('P', '/lib/a'), '/lib/a/x.mp4')
    expect(releaseBorrowed(db, [rec])).toEqual({ removed: [], kept: [] })
    expect(exists('recordings', rec)).toBe(true)
  })

  it('leaves a pre-existing visit and patient in place', () => {
    patient('P')
    const v = visit('P', '/lib/a')
    const rec = recording(v, '/lib/a/new.mp4')
    registerBorrowed(db, [{ recordingId: rec, createdVisitId: null, createdPatientId: null }])
    releaseBorrowed(db, [rec])
    expect(exists('recordings', rec)).toBe(false)
    expect(exists('assessments', v)).toBe(true)
    expect(exists('patients', 'P')).toBe(true)
  })

  it('keeps a created visit that still holds another file, and removes it with the last one', () => {
    const { rec, v } = borrowNew('P1', '/pc/a')
    const rec2 = recording(v, '/pc/a/y.mp4')
    registerBorrowed(db, [{ recordingId: rec2, createdVisitId: null, createdPatientId: null }])
    releaseBorrowed(db, [rec])
    expect(exists('assessments', v)).toBe(true)
    releaseBorrowed(db, [rec2])
    expect(exists('assessments', v)).toBe(false)
    expect(exists('patients', 'P1')).toBe(false)
  })

  it('keeps a created patient that has a patient bookmark', () => {
    const { rec } = borrowNew('P1')
    db.prepare("INSERT INTO marks (kind, ref_id, note, created_at) VALUES ('patient', 'P1', '', 't')").run()
    releaseBorrowed(db, [rec])
    expect(exists('patients', 'P1')).toBe(true)
  })

  it('releases everything left over at startup', () => {
    const a = borrowNew('P1', '/pc/a')
    const b = borrowNew('P2', '/pc/b')
    expect(releaseAllBorrowed(db).removed.sort()).toEqual([a.rec, b.rec].sort())
    expect(readBorrowed(db)).toEqual([])
    expect(releaseAllBorrowed(db)).toEqual({ removed: [], kept: [] })
  })
})

describe('keepBorrowed (Add)', () => {
  it('moves a borrow-created visit to the chosen patient and removes the emptied created patient', () => {
    patient('TARGET')
    const { rec, v } = borrowNew('unassigned')
    expect(keepBorrowed(db, [{ recordingId: rec, patientId: 'TARGET' }])).toEqual({ moved: [rec], stayed: [] })
    expect(visitPatient(v)).toBe('TARGET')
    expect(exists('patients', 'unassigned')).toBe(false)
    expect(readBorrowed(db)).toEqual([])
    // Kept rows are ordinary library rows now: a later release leaves them alone.
    releaseBorrowed(db, [rec])
    expect(exists('recordings', rec)).toBe(true)
  })

  it('leaves a pre-existing visit with its patient', () => {
    patient('P')
    patient('TARGET')
    const v = visit('P', '/lib/a')
    const rec = recording(v, '/lib/a/new.mp4')
    registerBorrowed(db, [{ recordingId: rec, createdVisitId: null, createdPatientId: null }])
    expect(keepBorrowed(db, [{ recordingId: rec, patientId: 'TARGET' }])).toEqual({ moved: [], stayed: [rec] })
    expect(visitPatient(v)).toBe('P')
    expect(readBorrowed(db)).toEqual([])
  })

  it('does not move a created visit that now also holds a non-borrowed file', () => {
    patient('TARGET')
    const { rec, v } = borrowNew('unassigned')
    recording(v, '/pc/a/scanned.mp4')
    expect(keepBorrowed(db, [{ recordingId: rec, patientId: 'TARGET' }]).stayed).toEqual([rec])
    expect(visitPatient(v)).toBe('unassigned')
  })

  it('moves a created visit holding two borrowed files when both are kept for the same patient', () => {
    patient('TARGET')
    const { rec, v } = borrowNew('unassigned')
    const rec2 = recording(v, '/pc/a/y.mp4')
    registerBorrowed(db, [{ recordingId: rec2, createdVisitId: null, createdPatientId: null }])
    expect(
      keepBorrowed(db, [
        { recordingId: rec, patientId: 'TARGET' },
        { recordingId: rec2, patientId: 'TARGET' }
      ])
    ).toEqual({ moved: [rec, rec2], stayed: [] })
    expect(visitPatient(v)).toBe('TARGET')
  })

  it('a sibling kept first (no patient) still counts as borrowed for the move', () => {
    patient('TARGET')
    const { rec, v } = borrowNew('unassigned')
    const rec2 = recording(v, '/pc/a/y.mp4')
    registerBorrowed(db, [{ recordingId: rec2, createdVisitId: null, createdPatientId: null }])
    expect(keepBorrowed(db, [{ recordingId: rec2 }, { recordingId: rec, patientId: 'TARGET' }])).toEqual({ moved: [rec], stayed: [] })
    expect(visitPatient(v)).toBe('TARGET')
  })

  it('two requests for one visit with different patients: the first wins, the second stays', () => {
    patient('A')
    patient('B')
    const { rec, v } = borrowNew('unassigned')
    const rec2 = recording(v, '/pc/a/y.mp4')
    registerBorrowed(db, [{ recordingId: rec2, createdVisitId: null, createdPatientId: null }])
    expect(
      keepBorrowed(db, [
        { recordingId: rec, patientId: 'A' },
        { recordingId: rec2, patientId: 'B' }
      ])
    ).toEqual({ moved: [rec], stayed: [rec2] })
    expect(visitPatient(v)).toBe('A')
  })

  it('keeps it where it is when no patient is given (Swap to the left)', () => {
    const { rec, v } = borrowNew('P1')
    expect(keepBorrowed(db, [{ recordingId: rec }])).toEqual({ moved: [], stayed: [] })
    expect(exists('recordings', rec)).toBe(true)
    expect(visitPatient(v)).toBe('P1')
    expect(readBorrowed(db)).toEqual([])
  })
})

describe('borrow option (guide §11 Add Videos must never borrow)', () => {
  it.each([
    ['undefined', undefined, false],
    ['{}', {}, false],
    ['{ borrow: false }', { borrow: false }, false],
    ["{ borrow: 'true' }", { borrow: 'true' }, false],
    ['{ borrow: true }', { borrow: true }, true]
  ])('%s', (_label, options, expected) => {
    expect(isBorrowOption(options)).toBe(expected)
  })

  it('registers and reports added rows only with { borrow: true }', () => {
    patient('P')
    const v = visit('P', '/pc/a')
    const rec = recording(v, '/pc/a/x.mp4')
    const rec2 = recording(v, '/pc/a/y.mp4')
    const added = [
      { recordingId: rec, createdVisitId: v, createdPatientId: 'P' },
      { recordingId: rec2, createdVisitId: null, createdPatientId: null }
    ]
    expect(borrowImported(db, added, {})).toBeUndefined()
    expect(readBorrowed(db)).toEqual([])
    expect(borrowImported(db, added, { borrow: true })).toEqual([
      { recordingId: rec, visitCreated: true },
      // Inherits the visit the first file's borrow created.
      { recordingId: rec2, visitCreated: true }
    ])
    expect(readBorrowed(db).map((e) => e.recordingId)).toEqual([rec, rec2])
  })
})
