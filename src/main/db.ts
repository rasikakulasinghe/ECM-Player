import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import initSqlJs, { type Database as SqlJsDatabase } from 'sql.js'
import { loadDbFile, writeDbFileAtomic, type DbRecovery } from './dbFile'
import { rowsFromExec, wrap, type Db } from './dbWrap'

export type { Db } from './dbWrap'
export type { DbRecovery } from './dbFile'

// better-sqlite3 needs a native (node-gyp) build, which this machine can't do
// without Visual Studio's C++ build tools installed. sql.js is pure WASM — no
// native compilation required — at the cost of being an in-memory database
// that we persist to disk ourselves after every write (atomically, with a
// one-behind `.bak`; see dbFile.ts). Multi-statement work goes through
// `getDb().transaction(fn)` so it persists all-or-nothing.

let db: Db | null = null
let rawDb: SqlJsDatabase | null = null
let dbFilePath: string | null = null
let startupRecovery: DbRecovery | null = null

// Column definitions reused both when first creating a table (`CREATE TABLE
// IF NOT EXISTS <name> ${...}`) and when rebuilding one during a migration
// (`CREATE TABLE <name> ${...}`), so the two can never drift apart.
const RECORDINGS_COLUMNS = `(
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    assessment_id INTEGER REFERENCES assessments(id) ON DELETE CASCADE,
    file_path     TEXT NOT NULL UNIQUE,
    file_name     TEXT NOT NULL,
    kind          TEXT NOT NULL CHECK (kind IN ('video','image','other')),
    study_type    TEXT,
    captured_at   TEXT,
    fps           REAL,
    frame_count   INTEGER,
    duration      REAL,
    codec         TEXT,
    thumb_path    TEXT,
    source        TEXT CHECK (source IN ('capture','converted') OR source IS NULL)
  )`

const VIDEO_NOTES_COLUMNS = `(
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    recording_id  INTEGER NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
    frame         INTEGER NOT NULL,
    note          TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL
  )`

// One row per annotated picture (AD-10): the drawn shapes plus the path of a
// hidden, shapes-free "base" image they're composited onto, so a saved
// annotation can be reopened and genuinely edited (including erasing shapes).
const ANNOTATIONS_COLUMNS = `(
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    recording_id  INTEGER NOT NULL UNIQUE REFERENCES recordings(id) ON DELETE CASCADE,
    base_path     TEXT NOT NULL,
    shapes_json   TEXT NOT NULL DEFAULT '[]',
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  )`

const PLAYLIST_ITEMS_COLUMNS = `(
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    playlist_id     INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    parent_group_id INTEGER REFERENCES playlist_items(id) ON DELETE CASCADE,
    position        INTEGER NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('recording','group','linked_folder')),
    recording_id    INTEGER REFERENCES recordings(id) ON DELETE CASCADE,
    name            TEXT,
    folder_path     TEXT,
    linked_at       TEXT,
    added_at        TEXT
  )`

function persist(): void {
  if (!rawDb || !dbFilePath) return
  writeDbFileAtomic(dbFilePath, rawDb.export())
}

/** What load-time recovery did, if anything (shown to the user once the window is up). */
export function getStartupRecovery(): DbRecovery | null {
  return startupRecovery
}

export async function initDb(): Promise<void> {
  if (db) return

  const SQL = await initSqlJs({
    locateFile: () => require.resolve('sql.js/dist/sql-wasm.wasm')
  })

  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  dbFilePath = join(dir, 'ecm-player.sqlite')

  const loaded = loadDbFile(SQL, dbFilePath)
  rawDb = loaded.db
  startupRecovery = loaded.recovery
  rawDb.run('PRAGMA foreign_keys = ON;')

  rawDb.run(`
    CREATE TABLE IF NOT EXISTS patients (
      id   TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assessments (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id      TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      folder_path     TEXT NOT NULL UNIQUE,
      raw_folder_name TEXT NOT NULL,
      date            TEXT
    );

    CREATE TABLE IF NOT EXISTS marks (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      kind       TEXT NOT NULL CHECK (kind IN ('patient','file')),
      ref_id     TEXT NOT NULL,
      note       TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS playlists (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `)
  rawDb.run(`CREATE TABLE IF NOT EXISTS recordings ${RECORDINGS_COLUMNS};`)
  rawDb.run(`CREATE TABLE IF NOT EXISTS video_notes ${VIDEO_NOTES_COLUMNS};`)
  rawDb.run(`CREATE TABLE IF NOT EXISTS playlist_items ${PLAYLIST_ITEMS_COLUMNS};`)
  rawDb.run(`CREATE TABLE IF NOT EXISTS annotations ${ANNOTATIONS_COLUMNS};`)

  db = wrap(rawDb, persist)
  migrate() // persists once, after its transaction commits
}

function tableExists(name: string): boolean {
  return rowsFromExec(rawDb!.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${name}'`)).length > 0
}

function hasDanglingForeignKey(table: string): boolean {
  if (!tableExists(table)) return false
  const fks = rowsFromExec(rawDb!.exec(`PRAGMA foreign_key_list(${table})`)) as { table: string }[]
  return fks.some((fk) => !tableExists(fk.table))
}

/** Rebuilds `table` from `columnsSql` (same columns, fixed-up foreign keys), copying over whatever rows it currently has. */
function rebuildTable(table: string, columnsSql: string): void {
  const tmp = `${table}_repair_tmp`
  rawDb!.run(`ALTER TABLE ${table} RENAME TO ${tmp};`)
  rawDb!.run(`CREATE TABLE ${table} ${columnsSql};`)
  rawDb!.run(`INSERT INTO ${table} SELECT * FROM ${tmp};`)
  rawDb!.run(`DROP TABLE ${tmp};`)
}

/**
 * Runs every migration step in one transaction, so a crash or error mid-way
 * leaves the schema exactly as it was. `PRAGMA foreign_keys` is a no-op inside
 * a transaction, so it is switched off before BEGIN and back on after COMMIT.
 */
function migrate(): void {
  rawDb!.run('PRAGMA foreign_keys = OFF;')
  try {
    db!.transaction(migrateSchema)
  } finally {
    rawDb!.run('PRAGMA foreign_keys = ON;')
  }
}

function migrateSchema(): void {
  // Additive migration: nullable `added_at` on playlist_items, backing the
  // "NEW" badge for items inserted by a rescan of an already-linked folder.
  // A plain ADD COLUMN (nullable, no default) is enough -- no rebuild -- but
  // it must run before any rebuildTable() below touches playlist_items,
  // since that uses `INSERT INTO ... SELECT * FROM tmp`, which requires the
  // old and new column counts to already match.
  if (tableExists('playlist_items')) {
    const playlistItemsColumns = rowsFromExec(rawDb!.exec('PRAGMA table_info(playlist_items)')) as { name: string }[]
    if (!playlistItemsColumns.some((c) => c.name === 'added_at')) {
      rawDb!.run('ALTER TABLE playlist_items ADD COLUMN added_at TEXT;')
    }
  }

  // Additive migration: nullable `source` on recordings, distinguishing a
  // saved frame capture ('capture') from an imported/scanned recording
  // (NULL) -- backs the gold CAPTURE badge and lets a capture be library-
  // tracked at save time instead of only after the next scan (AD-8). A
  // plain ADD COLUMN is enough -- no rebuild -- but it must run before any
  // rebuildTable('recordings', ...) below, for the same reason as above.
  if (tableExists('recordings')) {
    const recordingsColumns = rowsFromExec(rawDb!.exec('PRAGMA table_info(recordings)')) as { name: string }[]
    if (!recordingsColumns.some((c) => c.name === 'source')) {
      rawDb!.run("ALTER TABLE recordings ADD COLUMN source TEXT CHECK (source IN ('capture','converted') OR source IS NULL);")
    }
  }

  // Phase 1 created `recordings.assessment_id` as NOT NULL; Phase 2 needs it
  // nullable (for recordings added only via a playlist's linked folder, not
  // part of any patient assessment). SQLite can't drop a NOT NULL constraint
  // in place, so rebuild the table when an older schema is detected.
  const columns = rowsFromExec(rawDb!.exec('PRAGMA table_info(recordings)')) as { name: string; notnull: number }[]
  const assessmentIdCol = columns.find((c) => c.name === 'assessment_id')
  if (assessmentIdCol && assessmentIdCol.notnull === 1) {
    rebuildTable('recordings', RECORDINGS_COLUMNS)
  }

  // The Converter's 'converted' source (green CONVERTED badge, guide §17) is
  // newer than the CHECK on `recordings.source`; SQLite can't alter a CHECK in
  // place, so rebuild the table when the stored definition doesn't allow it.
  // Copied by explicit column list (not SELECT *), so column order can't misalign.
  const recordingsSql = rowsFromExec(rawDb!.exec("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'recordings'")) as { sql: string }[]
  if (recordingsSql[0] && /source/i.test(recordingsSql[0].sql) && !recordingsSql[0].sql.includes("'converted'")) {
    const cols = (rowsFromExec(rawDb!.exec('PRAGMA table_info(recordings)')) as { name: string }[]).map((c) => c.name).join(', ')
    rawDb!.run('ALTER TABLE recordings RENAME TO recordings_source_tmp;')
    rawDb!.run(`CREATE TABLE recordings ${RECORDINGS_COLUMNS};`)
    rawDb!.run(`INSERT INTO recordings (${cols}) SELECT ${cols} FROM recordings_source_tmp;`)
    rawDb!.run('DROP TABLE recordings_source_tmp;')
  }

  // Renaming `recordings` above (just now, or in an earlier run of a buggy
  // version of this same migration) makes SQLite silently rewrite any OTHER
  // table's foreign-key clause that pointed at `recordings` to point at its
  // temporary name instead — which no longer exists once that name is
  // dropped. Repair any table left referencing a table that doesn't exist.
  if (hasDanglingForeignKey('video_notes')) rebuildTable('video_notes', VIDEO_NOTES_COLUMNS)
  if (hasDanglingForeignKey('playlist_items')) rebuildTable('playlist_items', PLAYLIST_ITEMS_COLUMNS)
  if (hasDanglingForeignKey('annotations')) rebuildTable('annotations', ANNOTATIONS_COLUMNS)
}

export function getDb(): Db {
  if (!db) throw new Error('Database not initialized — call initDb() at app startup before using getDb()')
  return db
}

export function getSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row?.value ?? null
}

export function setSetting(key: string, value: string): void {
  getDb()
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .run(key, value)
}
