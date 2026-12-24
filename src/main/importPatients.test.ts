import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { settledPatients } from './importIds'
import { filePatients, type PatientsToFile } from './importPatients'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})
let db: Db
beforeEach(() => {
  const raw = new SQL.Database()
  createTables(raw)
  db = wrap(raw, () => {})
  migrate(raw, db)
})

const EXPORT = '11111111-2222-3333-4444-555555555555'
const made: string[] = []

/** One package patient P01 ("P01"), names hidden, as a second export of the same set has it. */
function file(over: Partial<PatientsToFile> = {}): ReturnType<typeof filePatients> {
  made.length = 0
  return filePatients(db, {
    manifest: { exportId: EXPORT, hidePatientNames: true },
    patients: [{ id: 'P01', name: 'P01' }],
    files: [],
    bookmarked: new Set(),
    resolutions: {},
    settled: settledPatients(db, EXPORT),
    folders: new Map([['P01', `D:/copy/${EXPORT}/P01`]]),
    unlinkedFolder: `D:/copy/${EXPORT}/Unlinked files`,
    visitName: 'Imported',
    makeFolder: (path) => made.push(path),
    ...over
  })
}
/** An earlier import's patient, visit and one file. */
function earlier(patientId = 'old-P01'): string {
  db.prepare("INSERT INTO patients (id, name) VALUES (?, 'P01')").run(patientId)
  db.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES (?, 'D:/old/P01', 'v')").run(patientId)
  db.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (1, 'D:/old/_media/a.mp4', 'a.mp4', 'video')").run()
  return 'D:/old/_media/a.mp4'
}
const count = (table: string): number => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
const reused = (destPath: string): PatientsToFile['files'][number] => ({ destPath, importedPatientId: 'P01', reusedEarlierCopy: true })
const fresh = (destPath: string, importedPatientId: string | null = 'P01'): PatientsToFile['files'][number] => ({ destPath, importedPatientId })

describe('filePatients (N10)', () => {
  it('adds nothing when every file is here already', () => {
    const res = file({ files: [reused(earlier())] })
    expect(res).toEqual({ patientIds: new Map(), visitIds: new Map(), unlinkedVisitId: null, created: 0 })
    expect([count('patients'), count('assessments'), made.length]).toEqual([1, 1, 0])
  })
  it('gives a bookmark, or a new file, to the patient that has the reused files', () => {
    const old = earlier()
    expect(file({ files: [reused(old)], bookmarked: new Set(['P01']) }).patientIds.get('P01')).toBe('old-P01')
    expect(count('assessments')).toBe(1)
    const res = file({ files: [reused(old), fresh('D:/copy/b.mp4')] })
    expect(res.created).toBe(0)
    expect(db.prepare('SELECT patient_id FROM assessments WHERE id = ?').get(res.visitIds.get('P01'))).toEqual({ patient_id: 'old-P01' })
    expect(made).toEqual([`D:/copy/${EXPORT}/P01`])
  })
  it('puts them there whatever the answer was, and also when the files are under two patients', () => {
    const old = earlier()
    db.prepare("INSERT INTO patients (id, name) VALUES ('other-P01', 'P01')").run()
    db.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('other-P01', 'D:/other', 'v')").run()
    db.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (2, 'D:/other/b.mp4', 'b.mp4', 'video')").run()
    const res = file({ files: [reused(old), reused('D:/other/b.mp4')], bookmarked: new Set(['P01']), resolutions: { P01: 'keep-separate' } })
    expect(res).toMatchObject({ created: 0, patientIds: new Map([['P01', 'old-P01']]), visitIds: new Map() })
    expect([count('patients'), count('assessments')]).toEqual([2, 2])
  })
  it('never files a patient under the shared "Unlinked files" one', () => {
    const res = file({ files: [reused(earlier('unlinked'))], bookmarked: new Set(['P01']) })
    expect(res.patientIds.get('P01')).toBe('11111111-P01')
  })
  it('makes a new patient and visit for new files, and finds them again with another copy folder (N11)', () => {
    const first = file({ files: [fresh('D:/copy/a.mp4')] })
    expect(first).toMatchObject({ created: 1, patientIds: new Map([['P01', '11111111-P01']]) })
    db.prepare("INSERT INTO patients (id, name) VALUES ('chosen', 'C')").run()
    db.prepare("UPDATE assessments SET patient_id = 'chosen'").run()
    const again = file({ files: [fresh('E:/x/a.mp4')], folders: new Map([['P01', `E:/x/${EXPORT}/P01`]]) })
    expect(again).toMatchObject({ created: 0, patientIds: new Map([['P01', 'chosen']]) })
  })
  it('makes "Unlinked files" only for a file of no patient that has no visit yet', () => {
    const old = earlier()
    expect(file({ files: [{ ...reused(old), importedPatientId: null }] }).unlinkedVisitId).toBeNull()
    expect(file({ files: [fresh('D:/copy/c.mp4', null)] }).unlinkedVisitId).not.toBeNull()
  })
})
