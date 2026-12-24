import initSqlJs, { type Database as SqlJsDatabase, type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { rowsFromExec, wrap } from './dbWrap'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

const rows = (raw: SqlJsDatabase, sql: string): Record<string, unknown>[] => rowsFromExec(raw.exec(sql))

/** A Phase-1 library: `recordings.assessment_id` NOT NULL, no `source` column, other tables pointing at it. */
function phase1(): SqlJsDatabase {
  const raw = new SQL.Database()
  raw.run('PRAGMA foreign_keys = ON;')
  raw.run(`
    CREATE TABLE patients (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE assessments (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE, folder_path TEXT NOT NULL UNIQUE, raw_folder_name TEXT NOT NULL, date TEXT);
    CREATE TABLE playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE recordings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
      file_path TEXT NOT NULL UNIQUE, file_name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('video','image','other')),
      study_type TEXT, captured_at TEXT, fps REAL, frame_count INTEGER, duration REAL, codec TEXT, thumb_path TEXT
    );
    CREATE TABLE video_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, recording_id INTEGER NOT NULL REFERENCES recordings(id) ON DELETE CASCADE, frame INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE TABLE playlist_items (id INTEGER PRIMARY KEY AUTOINCREMENT, playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE, parent_group_id INTEGER REFERENCES playlist_items(id) ON DELETE CASCADE, position INTEGER NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('recording','group','linked_folder')), recording_id INTEGER REFERENCES recordings(id) ON DELETE CASCADE, name TEXT, folder_path TEXT, linked_at TEXT);
    INSERT INTO patients VALUES ('p1', 'Jane');
    INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('p1', 'C:/v1', 'v1');
    INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (1, 'C:/v1/a.mp4', 'a.mp4', 'video');
    INSERT INTO recordings (assessment_id, file_path, file_name, kind) VALUES (1, 'C:/v1/b.png', 'b.png', 'image');
    INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (1, 4, 'n', 't');
    INSERT INTO playlists (name, created_at) VALUES ('pl', 't');
    INSERT INTO playlist_items (playlist_id, position, kind, recording_id) VALUES (1, 0, 'recording', 1);
  `)
  return raw
}

describe('indexes (CR-49, CR-50)', () => {
  const indexNames = (raw: SqlJsDatabase): string[] =>
    rows(raw, "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name").map((r) => String(r.name))

  it('survive the table rebuilds of an old library, and no row changes', () => {
    const raw = phase1()
    createTables(raw)
    migrate(raw, wrap(raw, () => {}))
    expect(indexNames(raw)).toHaveLength(8)
  })

  it('are added to a current library holding two paths that differ only in case, leaving both rows', () => {
    const raw = new SQL.Database()
    createTables(raw)
    raw.run("INSERT INTO recordings (file_path, file_name, kind) VALUES ('C:/v/a.mp4', 'a.mp4', 'video'), ('C:/V/A.MP4', 'A.MP4', 'video')")
    const before = rows(raw, 'SELECT * FROM recordings ORDER BY id')
    migrate(raw, wrap(raw, () => {}))
    migrate(raw, wrap(raw, () => {}))
    expect(rows(raw, 'SELECT * FROM recordings ORDER BY id')).toEqual(before)
    expect(indexNames(raw)).toContain('idx_recordings_path_nocase')
  })

  it('serve the case-insensitive path lookup', () => {
    const raw = new SQL.Database()
    createTables(raw)
    migrate(raw, wrap(raw, () => {}))
    const plan = rows(raw, "EXPLAIN QUERY PLAN SELECT * FROM recordings WHERE file_path = 'x' COLLATE NOCASE ORDER BY id LIMIT 1")
    expect(plan.map((r) => String(r.detail)).join(' ')).toContain('idx_recordings_path_nocase')
    // F10: the either-separator lookup (pathMatchSql) still uses it.
    const both = rows(raw, "EXPLAIN QUERY PLAN SELECT * FROM recordings WHERE file_path COLLATE NOCASE IN ('C:\\x', 'C:/x') ORDER BY id LIMIT 1")
    expect(both.map((r) => String(r.detail)).join(' ')).toContain('idx_recordings_path_nocase')
  })
})

describe('schema migration', () => {
  it('upgrades a Phase-1 library without losing rows, and the foreign keys point at real tables', () => {
    const raw = phase1()
    createTables(raw) // adds the tables a newer build introduced (annotations, ...)
    migrate(raw, wrap(raw, () => {}))

    expect(rows(raw, 'SELECT count(*) AS n FROM recordings')[0].n).toBe(2)
    expect(rows(raw, 'SELECT count(*) AS n FROM video_notes')[0].n).toBe(1)
    expect(rows(raw, 'SELECT count(*) AS n FROM playlist_items')[0].n).toBe(1)

    const cols = rows(raw, 'PRAGMA table_info(recordings)') as { name: string; notnull: number }[]
    expect(cols.find((c) => c.name === 'assessment_id')?.notnull).toBe(0)
    expect(cols.some((c) => c.name === 'source')).toBe(true)
    expect(rows(raw, 'PRAGMA table_info(playlist_items)').some((c) => c.name === 'added_at')).toBe(true)

    for (const table of ['video_notes', 'playlist_items', 'annotations']) {
      for (const fk of rows(raw, `PRAGMA foreign_key_list(${table})`) as { table: string }[]) {
        expect(rows(raw, `SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${fk.table}'`)).toHaveLength(1)
      }
    }
  })

  it('adds the empty `missing` column to recordings and visits, and keeps a stored answer on the next start', () => {
    const raw = phase1()
    createTables(raw)
    migrate(raw, wrap(raw, () => {}))
    expect(rows(raw, 'SELECT missing FROM recordings')).toEqual([{ missing: null }, { missing: null }])
    expect(rows(raw, 'SELECT missing FROM assessments')).toEqual([{ missing: null }])
    raw.run("UPDATE recordings SET missing = 'kept' WHERE id = 1")
    raw.run("UPDATE assessments SET missing = 'missing'")
    migrate(raw, wrap(raw, () => {}))
    expect(rows(raw, 'SELECT missing FROM recordings ORDER BY id')).toEqual([{ missing: 'kept' }, { missing: null }])
    expect(rows(raw, 'SELECT missing FROM assessments')).toEqual([{ missing: 'missing' }])
    expect(() => raw.run("UPDATE recordings SET missing = 'x'")).toThrow()
  })

  it("accepts source = 'converted' after migrating, and cascades still work", () => {
    const raw = phase1()
    createTables(raw)
    migrate(raw, wrap(raw, () => {}))
    raw.run("UPDATE recordings SET source = 'converted' WHERE id = 2")
    expect(rows(raw, 'SELECT source FROM recordings WHERE id = 2')[0].source).toBe('converted')

    raw.run('DELETE FROM recordings WHERE id = 1')
    expect(rows(raw, 'SELECT count(*) AS n FROM video_notes')[0].n).toBe(0)
    expect(rows(raw, 'SELECT count(*) AS n FROM playlist_items')[0].n).toBe(0)
  })

  it('is a no-op on a library that is already current', () => {
    const raw = new SQL.Database()
    raw.run('PRAGMA foreign_keys = ON;')
    createTables(raw)
    const db = wrap(raw, () => {})
    migrate(raw, db)
    raw.run("INSERT INTO patients VALUES ('p', 'x')")
    migrate(raw, db)
    expect(rows(raw, 'SELECT count(*) AS n FROM patients')[0].n).toBe(1)
  })
})

describe('NOT NULL rebuild (F15)', () => {
  it('copies by column name, so an old table with another column order keeps every value in place', () => {
    const raw = new SQL.Database()
    raw.run(`
      CREATE TABLE patients (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE assessments (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT NOT NULL, folder_path TEXT NOT NULL UNIQUE, raw_folder_name TEXT NOT NULL, date TEXT);
      CREATE TABLE recordings (
        file_name TEXT NOT NULL, id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, file_path TEXT NOT NULL UNIQUE,
        assessment_id INTEGER NOT NULL REFERENCES assessments(id), fps REAL
      );
      INSERT INTO patients VALUES ('p1', 'Jane');
      INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('p1', 'C:/v1', 'v1');
      INSERT INTO recordings (file_name, kind, file_path, assessment_id, fps) VALUES ('a.mp4', 'video', 'C:/v1/a.mp4', 1, 25);
    `)
    createTables(raw)
    migrate(raw, wrap(raw, () => {}))
    expect(rows(raw, 'SELECT id, file_name, kind, file_path, assessment_id, fps FROM recordings')).toEqual([
      { id: 1, file_name: 'a.mp4', kind: 'video', file_path: 'C:/v1/a.mp4', assessment_id: 1, fps: 25 }
    ])
  })
})

describe('annotations view_json (D9)', () => {
  it('is added to an annotations table that lacks it, keeping its rows', () => {
    const raw = phase1()
    raw.run(`CREATE TABLE annotations (id INTEGER PRIMARY KEY AUTOINCREMENT, recording_id INTEGER NOT NULL UNIQUE REFERENCES recordings(id) ON DELETE CASCADE, base_path TEXT NOT NULL, shapes_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO annotations (recording_id, base_path, shapes_json, created_at, updated_at) VALUES (2, 'C:/b.png', '[]', 't', 't');`)
    createTables(raw)
    migrate(raw, wrap(raw, () => {}))
    expect(rows(raw, 'PRAGMA table_info(annotations)').map((c) => c.name)).toContain('view_json')
    expect(rows(raw, 'SELECT recording_id, view_json FROM annotations')).toEqual([{ recording_id: 2, view_json: null }])
  })
})

describe('assessments source_folder (M4)', () => {
  /** A library from before source folders: one data folder and visits in it, in its _Imported folder, and elsewhere. */
  function oldLibrary(root: string | null): SqlJsDatabase {
    const raw = phase1()
    createTables(raw)
    if (root) raw.run('INSERT INTO settings (key, value) VALUES (?, ?)', ['root_folder', root])
    raw.run(`
      INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('p1', '/data/09-12-2026/1_2_A_20261209', 'a');
      INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('p1', '/data/_Imported/x/1_2_A_20261210', 'b');
      INSERT INTO assessments (patient_id, folder_path, raw_folder_name) VALUES ('p1', '/elsewhere/1_2_A_20261211', 'c');
    `)
    return raw
  }

  it('is added, tagging only the visits a scan of the old data folder finds', () => {
    const raw = oldLibrary('/data')
    migrate(raw, wrap(raw, () => {}))
    expect(rows(raw, 'SELECT raw_folder_name, source_folder FROM assessments ORDER BY id')).toEqual([
      { raw_folder_name: 'v1', source_folder: null },
      { raw_folder_name: 'a', source_folder: '/data' },
      { raw_folder_name: 'b', source_folder: null },
      { raw_folder_name: 'c', source_folder: null }
    ])
  })

  it('leaves every visit untagged when there was no data folder', () => {
    const raw = oldLibrary(null)
    migrate(raw, wrap(raw, () => {}))
    expect(rows(raw, 'SELECT count(*) AS n FROM assessments WHERE source_folder IS NOT NULL')[0].n).toBe(0)
  })

  it('tags only once: a later migration keeps what a scan wrote', () => {
    const raw = oldLibrary('/data')
    const db = wrap(raw, () => {})
    migrate(raw, db)
    raw.run("UPDATE assessments SET source_folder = NULL WHERE raw_folder_name = 'a'")
    migrate(raw, db)
    expect(rows(raw, "SELECT source_folder FROM assessments WHERE raw_folder_name = 'a'")[0].source_folder).toBeNull()
  })

  it('is part of a fresh library', () => {
    const raw = new SQL.Database()
    createTables(raw)
    expect(rows(raw, 'PRAGMA table_info(assessments)').map((c) => c.name)).toContain('source_folder')
  })
})

describe('assessments patient_by_user (N5)', () => {
  it('is added to an older library with every visit unmarked, and is part of a fresh one', () => {
    const old = phase1()
    createTables(old)
    migrate(old, wrap(old, () => {}))
    migrate(old, wrap(old, () => {}))
    expect(rows(old, 'SELECT patient_id, patient_by_user FROM assessments')).toEqual([{ patient_id: 'p1', patient_by_user: null }])
    const fresh = new SQL.Database()
    createTables(fresh)
    expect(rows(fresh, 'PRAGMA table_info(assessments)').map((c) => c.name)).toContain('patient_by_user')
  })
})

describe('saving at start (N6)', () => {
  it('saves a new or migrated library once, and a current one not at all', () => {
    let saves = 0
    const save = (): void => void saves++
    const old = phase1()
    createTables(old)
    migrate(old, wrap(old, save))
    expect(saves).toBe(1)
    createTables(old)
    migrate(old, wrap(old, save))
    expect(saves).toBe(1)
    const fresh = new SQL.Database()
    createTables(fresh)
    migrate(fresh, wrap(fresh, save))
    expect(saves).toBe(2)
  })
  it('saves a recovered library once, also when it is migrated: a second save would replace the healthy .bak', () => {
    let saves = 0
    const old = phase1()
    createTables(old)
    migrate(old, wrap(old, () => void saves++), true)
    expect(saves).toBe(1)
    migrate(old, wrap(old, () => void saves++), true)
    expect(saves).toBe(2)
  })
  it('leaves the library as it was when a step fails', () => {
    const raw = phase1()
    const before = rows(raw, 'SELECT name, sql FROM sqlite_master ORDER BY name')
    // Dropping the rebuild's old table fails, half-way through.
    const run = raw.run.bind(raw)
    raw.run = ((sql: string, ...rest: []) => {
      if (/^DROP TABLE/.test(sql)) throw new Error('disk I/O error')
      return run(sql, ...rest)
    }) as typeof raw.run
    expect(() => migrate(raw, wrap(raw, () => {}))).toThrow('disk I/O error')
    raw.run = run
    expect(rows(raw, 'SELECT name, sql FROM sqlite_master ORDER BY name')).toEqual(before)
  })
})

describe("a library from before the 'converted' source (NT5)", () => {
  it('keeps captures, notes, playlists and drawings', () => {
    const raw = new SQL.Database()
    createTables(raw)
    migrate(raw, wrap(raw, () => {}))
    raw.run('PRAGMA foreign_keys = OFF;')
    const { sql } = rows(raw, "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'recordings'")[0] as { sql: string }
    raw.run('DROP TABLE recordings;')
    raw.run(sql.replace("'capture','converted'", "'capture'"))
    raw.run(`
      INSERT INTO recordings (id, file_path, file_name, kind, source) VALUES (7, 'C:/v/f.png', 'f.png', 'image', 'capture');
      INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (7, 4, 'apex', 't');
      INSERT INTO playlists (id, name, created_at) VALUES (1, 'pl', 't');
      INSERT INTO playlist_items (playlist_id, position, kind, recording_id) VALUES (1, 0, 'recording', 7);
      INSERT INTO annotations (recording_id, base_path, shapes_json, created_at, updated_at) VALUES (7, 'C:/b.png', '[1]', 't', 't');
    `)
    const saved = (): unknown[] => [
      rows(raw, 'SELECT id, file_path, source FROM recordings'),
      rows(raw, 'SELECT recording_id, frame, note FROM video_notes'),
      rows(raw, 'SELECT playlist_id, recording_id FROM playlist_items'),
      rows(raw, 'SELECT recording_id, base_path, shapes_json FROM annotations')
    ]
    const before = saved()
    migrate(raw, wrap(raw, () => {}))
    expect(saved()).toEqual(before)
    raw.run("UPDATE recordings SET source = 'converted'")
    raw.run('DELETE FROM recordings')
    expect(rows(raw, 'SELECT * FROM annotations')).toEqual([])
  })
})

it('stores the drive of recordings and visits in an older library too (N7)', () => {
  const raw = new SQL.Database()
  createTables(raw)
  for (const table of ['recordings', 'assessments']) raw.run(`ALTER TABLE ${table} DROP COLUMN volume`)
  migrate(raw, wrap(raw, () => {}))
  for (const table of ['recordings', 'assessments']) expect(() => raw.run(`UPDATE ${table} SET volume = 'A'`)).not.toThrow()
})
