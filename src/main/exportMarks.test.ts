import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { wrap, type Db } from './dbWrap'
import { exportFileMarks, exportPatientMarks, exportVideoNotes } from './exportMarks'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

let db: Db
beforeEach(() => {
  const raw = new SQL.Database()
  raw.run(`
    CREATE TABLE video_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, recording_id INTEGER NOT NULL, frame INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE TABLE marks (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ref_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  `)
  db = wrap(raw, () => {})
  db.prepare('INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, ?, ?, ?)').run(1, 5, '', 't')
  db.prepare('INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, ?, ?, ?)').run(1, 9, 'look here', 't')
  db.prepare('INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, ?, ?, ?)').run(2, 1, 'other', 't')
  db.prepare('INSERT INTO marks (kind, ref_id, note, created_at) VALUES (?, ?, ?, ?)').run('file', '1', '', 't')
  db.prepare('INSERT INTO marks (kind, ref_id, note, created_at) VALUES (?, ?, ?, ?)').run('file', '2', 'x', 't')
  db.prepare('INSERT INTO marks (kind, ref_id, note, created_at) VALUES (?, ?, ?, ?)').run('patient', 'P1', '', 't')
  db.prepare('INSERT INTO marks (kind, ref_id, note, created_at) VALUES (?, ?, ?, ?)').run('patient', '1', 'not a file', 't')
})

describe('export notes and bookmarks', () => {
  it('returns an empty-note video note along with the others, only for the given recordings', () => {
    const rows = exportVideoNotes(db, [1])
    expect(rows.map((r) => r.frame).sort()).toEqual([5, 9])
  })
  it('returns an empty-note file bookmark, and never a patient bookmark whose id looks like a recording id', () => {
    expect(exportFileMarks(db, [1]).map((m) => m.ref_id)).toEqual(['1'])
    expect(exportFileMarks(db, [1])[0].note).toBe('')
  })
  it('returns an empty-note patient bookmark for the given patients', () => {
    expect(exportPatientMarks(db, ['P1'])).toEqual([{ ref_id: 'P1', note: '' }])
  })
  it('asks for nothing when there is nothing to ask about', () => {
    expect(exportVideoNotes(db, [])).toEqual([])
    expect(exportFileMarks(db, [])).toEqual([])
    expect(exportPatientMarks(db, [])).toEqual([])
  })
})
