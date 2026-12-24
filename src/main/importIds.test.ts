import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { assessmentFolderNames, localPatientIdFor, patientQuestions, resolveImportedPatient } from './importIds'

async function library(): Promise<Db> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  createTables(raw)
  const db = wrap(raw, () => {})
  migrate(raw, db)
  return db
}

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
  const visit = (db: Db, patientId: string, folder: string): void => {
    db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date) VALUES (?, ?, ?, NULL)').run(patientId, folder, 'x')
  }

  it('creates a free id, merges into an existing one, and keeps a clash separate under a new id', async () => {
    const db = await library()
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Ann', resolution: undefined })).toEqual({ localPatientId: 'P1', created: true })
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Ann', resolution: 'merge' })).toEqual({ localPatientId: 'P1', created: false })
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Bob', resolution: 'keep-separate' })).toEqual({ localPatientId: 'P1-2', created: true })
    // Nobody was asked: never joined with the other person.
    expect(resolveImportedPatient(db, { desiredId: 'P1', name: 'Cid', resolution: undefined })).toEqual({ localPatientId: 'P1-3', created: true })
  })
})

describe('patientQuestions (N10, N11, ND8)', () => {
  const EXPORT = '11111111-2222-3333-4444-555555555555'
  const bob = [{ id: 'P1', name: 'Bob' }]
  const ask = (db: Db, exportId = EXPORT, owner: string | null = null): ReturnType<typeof patientQuestions> =>
    patientQuestions(db, { exportId, hidePatientNames: false }, bob, new Map([['P1', `D:\\i\\${exportId}\\Bob`]]), async () => owner)
  const visit = (db: Db, patientId: string, drive: string): unknown =>
    db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES (?, ?, ?)').run(patientId, `${drive}:\\i\\${EXPORT}\\Bob`, 'x')
  const people = async (): Promise<Db> => {
    const db = await library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('P1', 'Ann'), ('P1-2', 'Bob'), ('P9', 'Moved')").run()
    return db
  }

  it('asks about an id used here with another name', async () => {
    expect(await ask(await people())).toEqual({ patientConflicts: [{ importedId: 'P1', importedName: 'Bob', localName: 'Ann' }], settledPatients: [] })
  })

  it('says which patient an earlier import chose, wherever that one copied its files to', async () => {
    const db = await people()
    visit(db, 'P1-2', 'E')
    expect(await ask(db)).toEqual({ patientConflicts: [], settledPatients: [{ importedId: 'P1', localId: 'P1-2', localName: 'Bob' }] })
    // Another export of the same patient is a new question...
    expect((await ask(db, EXPORT.replace('1', '9'))).patientConflicts).toHaveLength(1)
    // ...unless the files are here already.
    expect(await ask(db, EXPORT.replace('1', '9'), 'P1-2')).toEqual({ patientConflicts: [], settledPatients: [{ importedId: 'P1', localId: 'P1-2', localName: 'Bob' }] })
  })

  it('goes by the very folder when copies in two folders are under two patients', async () => {
    const db = await people()
    visit(db, 'P1-2', 'E')
    visit(db, 'P9', 'D')
    expect((await ask(db)).settledPatients).toEqual([{ importedId: 'P1', localId: 'P9', localName: 'Moved' }])
  })

  it('says nothing when the same patient is simply here', async () => {
    const db = await library()
    db.prepare("INSERT INTO patients (id, name) VALUES ('P1', 'Bob')").run()
    expect(await ask(db)).toEqual({ patientConflicts: [], settledPatients: [] })
  })
})
