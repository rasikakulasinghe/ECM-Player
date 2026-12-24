import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap } from './dbWrap'
import { libraryPatientNames } from './patientNames'

describe('libraryPatientNames (NT23)', () => {
  it('includes patients the patient tree leaves out: their names can still stand in notes and playlists', async () => {
    const SQL = await initSqlJs()
    const raw = new SQL.Database()
    createTables(raw)
    const db = wrap(raw, () => undefined)
    migrate(raw, db)
    const patient = (id: string, name: string): unknown => db.prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(id, name)
    const visit = (id: string, folder: string, source: string): number =>
      Number(db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name, source_folder) VALUES (?, ?, ?, ?)').run(id, folder, folder, source).lastInsertRowid)
    patient('1', 'No Visits')
    patient('2', 'Removed Source')
    visit('2', 'E:\\Gone\\v', 'E:\\Gone')
    patient('3', 'Only Missing')
    db.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind, missing) VALUES (?, 'D:\\v\\a.mp4', 'a.mp4', 'video', 'kept')").run(visit('3', 'D:\\v', 'D:\\'))

    const names = libraryPatientNames(db).map((p) => `${p.id} ${p.name}`)
    expect(names.sort()).toEqual(['1 No Visits', '2 Removed Source', '3 Only Missing'])
  })
})
