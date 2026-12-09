import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { wrap, type Db } from './dbWrap'
import { createImportedRows, visitForFolder, type ParseFolderName } from './importVisits'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

let db: Db
beforeEach(() => {
  const raw = new SQL.Database()
  raw.run(`
    CREATE TABLE patients (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE assessments (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT NOT NULL, folder_path TEXT NOT NULL UNIQUE, raw_folder_name TEXT NOT NULL, date TEXT);
  `)
  db = wrap(raw, () => {})
})

// "P1_x_Name_2026" style folders name patient P1; anything else is unassigned.
const parse: ParseFolderName = (name) => (name.startsWith('P1_') ? { patientId: 'P1', name: 'Name', date: '2026-01-01' } : null)

describe('import bookkeeping (added rows)', () => {
  it('two files in a new folder both report the created visit and patient', () => {
    const added = createImportedRows()
    const v1 = visitForFolder(db, '/pc/new', parse)
    const a = added.add(v1, 10)
    const v2 = visitForFolder(db, '/pc/new', parse)
    const b = added.add(v2, 11)
    expect(v2.createdVisit).toBe(false)
    expect(a).toEqual({ recordingId: 10, createdVisitId: v1.id, createdPatientId: 'unassigned' })
    expect(b).toEqual({ recordingId: 11, createdVisitId: v1.id, createdPatientId: 'unassigned' })
    expect(added.rows).toEqual([a, b])
  })

  it('a file in an existing visit reports nulls', () => {
    db.prepare("INSERT INTO patients (id, name) VALUES ('P1', 'Name')").run()
    db.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('P1', '/lib/a', 'a')").run()
    const added = createImportedRows()
    expect(added.add(visitForFolder(db, '/lib/a', parse), 5)).toEqual({ recordingId: 5, createdVisitId: null, createdPatientId: null })
  })

  it('a new visit under an existing patient reports the visit but no created patient', () => {
    db.prepare("INSERT INTO patients (id, name) VALUES ('P1', 'Name')").run()
    const added = createImportedRows()
    const visit = visitForFolder(db, '/pc/P1_x_Name_2026', parse)
    expect(visit.createdVisit).toBe(true)
    expect(added.add(visit, 7)).toEqual({ recordingId: 7, createdVisitId: visit.id, createdPatientId: null })
  })
})

describe('visits for real folder names', () => {
  it('dates a dateless patient folder from its enclosing day folder', () => {
    const visit = visitForFolder(db, '/pc/02-12-2026/1_26_NAME')
    expect(visit.createdPatientId).toBe('1')
    expect(db.prepare('SELECT patient_id, date FROM assessments WHERE id = ?').get(visit.id)).toEqual({ patient_id: '1', date: '2026-12-02' })
  })
})
