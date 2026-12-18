import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { assessmentFolderNames, localPatientIdFor, resolveImportedPatient } from './importIds'

describe('localPatientIdFor', () => {
  it('namespaces hidden-name ids by export, keeps real ids', () => {
    const hidden = { exportId: 'aaaaaaaa-1111', hidePatientNames: true }
    const other = { exportId: 'bbbbbbbb-2222', hidePatientNames: true }
    expect(localPatientIdFor(hidden, 'P01')).toBe('aaaaaaaa-P01')
    expect(localPatientIdFor(hidden, 'P01')).not.toBe(localPatientIdFor(other, 'P01'))
    expect(localPatientIdFor({ exportId: 'x', hidePatientNames: false }, 'MRN7')).toBe('MRN7')
  })
})

describe('assessmentFolderNames', () => {
  it('gives same-named patients separate folders', () => {
    const m = assessmentFolderNames([
      { id: 'a', name: 'Jane Doe' },
      { id: 'b', name: 'jane doe' },
      { id: 'c', name: 'Jane Doe' },
      { id: 'd', name: 'Sam' }
    ])
    expect(m.get('a')).toBe('Jane Doe')
    expect(m.get('b')).toBe('jane doe (2)')
    expect(m.get('c')).toBe('Jane Doe (3)')
    expect(m.get('d')).toBe('Sam')
  })
})

describe('resolveImportedPatient (T3)', () => {
  async function library(): Promise<Db> {
    const SQL = await initSqlJs()
    const raw = new SQL.Database()
    createTables(raw)
    const db = wrap(raw, () => {})
    migrate(raw, db)
    return db
  }
  const visit = (db: Db, patientId: string, folder: string): void => {
    db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date) VALUES (?, ?, ?, NULL)').run(patientId, folder, 'x')
  }

  it('creates a free id, merges into an existing one, and keeps a clash separate under a new id', async () => {
    const db = await library()
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Ann', resolution: undefined, assessmentFolder: 'C:/i/Ann' })).toEqual({ localPatientId: 'P1', created: true })
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Ann', resolution: 'merge', assessmentFolder: 'C:/i2/Ann' })).toEqual({ localPatientId: 'P1', created: false })
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Bob', resolution: 'keep-separate', assessmentFolder: 'C:/i3/Bob' })).toEqual({ localPatientId: 'P1-2', created: true })
  })

  it('a re-import reuses the patient its folder already belongs to and never mints P1-3 (E-27)', async () => {
    const db = await library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('P1', 'Ann'), ('P1-2', 'Bob')").run()
    visit(db, 'P1-2', 'C:/i/Bob')
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Bob', resolution: 'keep-separate', assessmentFolder: 'C:/i/Bob' })).toEqual({
      localPatientId: 'P1-2',
      created: false
    })
    expect((db.prepare('SELECT COUNT(*) AS n FROM patients').get() as { n: number }).n).toBe(2)
  })
})
