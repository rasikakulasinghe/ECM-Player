import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { wrap, type Db } from './dbWrap'
import { createImportedRows, importFilesCore, visitForFolder, type ParseFolderName } from './importVisits'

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

describe('importFilesCore (F4, T5)', () => {
  const probed = { fps: 30, frameCount: 90, duration: 3, codec: 'h264', thumbPath: null }
  const classify = (ext: string): 'video' | 'image' | 'other' => (ext === '.mp4' ? 'video' : ext === '.png' ? 'image' : 'other')

  async function full(): Promise<Db> {
    const { createTables, migrate } = await import('./dbSchema')
    const raw = new SQL.Database()
    createTables(raw)
    const d = wrap(raw, () => {})
    migrate(raw, d)
    return d
  }
  const count = (d: Db, table: string): number => (d.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

  it('a file that cannot be read leaves no empty visit or patient', async () => {
    const d = await full()
    const res = await importFilesCore(d, ['C:\\pc\\P1_x\\a.mp4'], {
      probe: async () => {
        throw new Error('bad')
      },
      classify,
      parse,
      platform: 'win32'
    })
    expect(res.skipped).toEqual(['a.mp4: could not read this file'])
    expect(count(d, 'assessments')).toBe(0)
    expect(count(d, 'patients')).toBe(0)
  })

  it('adds a new file under its folder visit and reports the created visit and patient', async () => {
    const d = await full()
    const res = await importFilesCore(d, ['C:\\pc\\P1_x\\a.mp4', 'C:\\pc\\P1_x\\b.mp4'], { probe: async () => probed, classify, parse, platform: 'win32' })
    expect(res.recordingIds).toHaveLength(2)
    expect(res.added.every((r) => r.createdVisitId !== null && r.createdPatientId === 'P1')).toBe(true)
    expect(count(d, 'assessments')).toBe(1)
  })

  it('attaches a linked-folder-only row (no visit) to its folder visit, and leaves a known row untouched', async () => {
    const d = await full()
    d.prepare("INSERT INTO recordings (file_path, file_name, kind) VALUES ('C:\\pc\\P1_x\\a.mp4', 'a.mp4', 'video')").run()
    const res = await importFilesCore(d, ['c:/PC/P1_x/a.mp4'], { probe: async () => probed, classify, parse, platform: 'win32' })
    expect(res.added).toEqual([])
    expect(res.recordingIds).toHaveLength(1)
    const row = d.prepare('SELECT assessment_id FROM recordings').get() as { assessment_id: number | null }
    expect(row.assessment_id).not.toBeNull()
    // Imported again: nothing changes.
    const again = await importFilesCore(d, ['C:\\pc\\P1_x\\a.mp4'], { probe: async () => probed, classify, parse, platform: 'win32' })
    expect(again.recordingIds).toEqual(res.recordingIds)
    expect(count(d, 'recordings')).toBe(1)
    expect(count(d, 'assessments')).toBe(1)
  })

  it('un-hides a visit of a removed source when a file is added into it, and keeps a listed source (M9)', async () => {
    const d = await full()
    d.prepare("INSERT INTO patients (id, name) VALUES ('P1', 'Name')").run()
    d.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name, source_folder) VALUES ('P1', 'B:\\P1_x', 'P1_x', 'B:\\')").run()
    d.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name, source_folder) VALUES ('P1', 'A:\\P1_y', 'P1_y', 'A:\\')").run()
    d.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name, source_folder) VALUES ('P1', 'B:\\P1_z', 'P1_z', 'B:\\')").run()
    d.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (3, 'B:\\P1_z\\known.mp4', 'known.mp4', 'video')").run()
    const deps = { probe: async () => probed, classify, parse, platform: 'win32', sources: ['a:\\'] }
    await importFilesCore(d, ['B:\\P1_x\\new.mp4', 'A:\\P1_y\\new.mp4', 'B:\\P1_z\\known.mp4'], deps)
    expect(d.prepare('SELECT raw_folder_name, source_folder FROM assessments ORDER BY id').all()).toEqual([
      { raw_folder_name: 'P1_x', source_folder: null },
      { raw_folder_name: 'P1_y', source_folder: 'A:\\' },
      { raw_folder_name: 'P1_z', source_folder: null }
    ])
  })

  it('clears the missing marks of a file picked again, and of a whole visit that leaves its removed source', async () => {
    const d = await full()
    d.prepare("INSERT INTO patients (id, name) VALUES ('P1', 'Name')").run()
    for (const root of ['A:', 'B:']) {
      d.prepare("INSERT INTO assessments (patient_id, folder_path, raw_folder_name, source_folder, missing) VALUES ('P1', ?, 'v', ?, 'missing')").run(`${root}\\v`, `${root}\\`)
    }
    for (const [visit, path] of [[1, 'A:\\v\\a.mp4'], [1, 'A:\\v\\b.mp4'], [2, 'B:\\v\\a.mp4'], [2, 'B:\\v\\b.mp4']]) {
      d.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind, missing) VALUES (?, ?, 'f', 'video', 'kept')").run(visit, path)
    }
    await importFilesCore(d, ['A:\\v\\a.mp4', 'B:\\v\\a.mp4'], { probe: async () => probed, classify, parse, platform: 'win32', sources: ['A:\\'] })
    // A: is still a source, so its other file waits for the next check; B:'s files are never checked again.
    expect(d.prepare('SELECT missing FROM recordings ORDER BY id').all()).toEqual([{ missing: null }, { missing: 'kept' }, { missing: null }, { missing: null }])
    expect(d.prepare('SELECT missing FROM assessments WHERE id = 2').get()).toEqual({ missing: null })
  })

  it('leaves a linked folder\'s file without a visit when compare picks it, and files it when it is added (N16)', async () => {
    const d = await full()
    d.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (NULL, 'C:\\pc\\P1_x\\a.mp4', 'a.mp4', 'video')").run()
    const deps = { probe: async () => probed, classify, parse, platform: 'win32' }
    const res = await importFilesCore(d, ['C:\\pc\\P1_x\\a.mp4'], { ...deps, borrow: true })
    expect(res).toEqual({ recordingIds: [1], skipped: [], added: [] })
    expect([count(d, 'patients'), count(d, 'assessments')]).toEqual([0, 0])
    await importFilesCore(d, ['C:\\pc\\P1_x\\a.mp4'], deps)
    expect([count(d, 'patients'), count(d, 'assessments')]).toEqual([1, 1])
  })

  it('skips DICOM and unknown files with a pointer to the Converter', async () => {
    const d = await full()
    const res = await importFilesCore(d, ['C:\\pc\\x\\a.dcm', 'C:\\pc\\x\\b.xyz'], { probe: async () => probed, classify, parse, platform: 'win32' })
    expect(res.skipped[0]).toMatch(/DICOM files need converting first/)
    expect(res.skipped[1]).toMatch(/unrecognised file type/)
    expect(count(d, 'recordings')).toBe(0)
  })

  it('finds a visit whose folder is spelt with another case or separator (F10)', () => {
    const d = db
    const first = visitForFolder(d, 'C:\\pc\\P1_x', parse, 'win32')
    const second = visitForFolder(d, 'c:/PC/p1_x', parse, 'win32')
    expect(second).toEqual({ id: first.id, createdVisit: false, createdPatientId: null })
  })
})

describe('the images folder of a visit (N9)', () => {
  it('files a picture picked from it under the visit itself, as a scan does', () => {
    const picked = visitForFolder(db, '/lib/P1_x_Name_2026/Images', parse)
    expect(db.prepare('SELECT patient_id, folder_path FROM assessments').all()).toEqual([{ patient_id: 'P1', folder_path: '/lib/P1_x_Name_2026' }])
    expect(visitForFolder(db, '/lib/P1_x_Name_2026', parse).id).toBe(picked.id)
  })
  it('leaves an images folder elsewhere as its own visit', () => {
    visitForFolder(db, '/teaching/images', parse)
    expect(db.prepare('SELECT patient_id, folder_path FROM assessments').all()).toEqual([{ patient_id: 'unassigned', folder_path: '/teaching/images' }])
  })
})
