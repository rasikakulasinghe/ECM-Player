import type { Database as SqlJsDatabase } from 'sql.js'
import { rowsFromExec, type Db } from './dbWrap'
import { scannableUnder } from './sourceFolders'

// The library's tables and the migrations that bring an older file up to date. Electron-free, so a
// migration can be tested on an in-memory sql.js database (BUG-REVIEW V-1).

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
    source        TEXT CHECK (source IN ('capture','converted') OR source IS NULL),
    missing       TEXT CHECK (missing IN ('missing','kept') OR missing IS NULL),
    volume        TEXT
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
    updated_at    TEXT NOT NULL,
    view_json     TEXT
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

/** Creates every table that does not exist yet (a fresh library, or the tables a newer build added). */
export function createTables(rawDb: SqlJsDatabase): void {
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
      date            TEXT,
      source_folder   TEXT,
      missing         TEXT CHECK (missing IN ('missing','kept') OR missing IS NULL),
      patient_by_user INTEGER,
      volume          TEXT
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

}

function tableExists(rawDb: SqlJsDatabase, name: string): boolean {
  return rowsFromExec(rawDb.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${name}'`)).length > 0
}

function hasDanglingForeignKey(rawDb: SqlJsDatabase, table: string): boolean {
  if (!tableExists(rawDb, table)) return false
  const fks = rowsFromExec(rawDb.exec(`PRAGMA foreign_key_list(${table})`)) as { table: string }[]
  return fks.some((fk) => !tableExists(rawDb, fk.table))
}

/** Rebuilds `table` from `columnsSql` (same columns, fixed-up foreign keys), copying over whatever rows it currently has. */
function rebuildTable(rawDb: SqlJsDatabase, table: string, columnsSql: string): void {
  const tmp = `${table}_repair_tmp`
  rawDb.run(`ALTER TABLE ${table} RENAME TO ${tmp};`)
  rawDb.run(`CREATE TABLE ${table} ${columnsSql};`)
  // F15: copied by an explicit column list (the columns both tables have), never `SELECT *` by
  // position, so an older table with another column order can't misalign.
  const columnsOf = (name: string): string[] => (rowsFromExec(rawDb.exec(`PRAGMA table_info(${name})`)) as { name: string }[]).map((c) => c.name)
  const wanted = new Set(columnsOf(table))
  const cols = columnsOf(tmp)
    .filter((c) => wanted.has(c))
    .join(', ')
  rawDb.run(`INSERT INTO ${table} (${cols}) SELECT ${cols} FROM ${tmp};`)
  rawDb.run(`DROP TABLE ${tmp};`)
}

/**
 * Runs every migration step in one transaction, so a crash or error mid-way
 * leaves the schema exactly as it was. `PRAGMA foreign_keys` is a no-op inside
 * a transaction, so it is switched off before BEGIN and back on after COMMIT.
 * Saved only when a step changed something: a save on every start would replace `.bak` with
 * a copy of the same library (N6). Every step changes the schema, so its version tells.
 * `needsSave` saves in any case (see `loadDbFile`). Once, never twice: after a recovery a second
 * save would put the new file over the healthy `.bak`.
 */
export function migrate(rawDb: SqlJsDatabase, db: Db, needsSave = false): void {
  const schemaVersion = (): unknown => rowsFromExec(rawDb.exec('PRAGMA schema_version'))[0]?.schema_version
  const before = schemaVersion()
  rawDb.run('PRAGMA foreign_keys = OFF;')
  try {
    // Not `db.transaction`, which always saves.
    rawDb.run('BEGIN')
    try {
      migrateSchema(rawDb)
      rawDb.run('COMMIT')
    } catch (err) {
      try {
        rawDb.run('ROLLBACK')
      } catch {
        // SQLite may have ended the transaction itself; `err` is what went wrong.
      }
      throw err
    }
  } finally {
    rawDb.run('PRAGMA foreign_keys = ON;')
  }
  // The usual save after a transaction: a failure is retried, never thrown (N3).
  if (needsSave || schemaVersion() !== before) db.transaction(() => undefined)
}

function migrateSchema(rawDb: SqlJsDatabase): void {
  // Additive migration (D9): nullable `view_json` on annotations, the brightness/contrast baked into
  // an annotated picture, so a re-edit starts from it. Before any rebuild of the table below.
  if (tableExists(rawDb, 'annotations')) {
    const annotationColumns = rowsFromExec(rawDb.exec('PRAGMA table_info(annotations)')) as { name: string }[]
    if (!annotationColumns.some((c) => c.name === 'view_json')) {
      rawDb.run('ALTER TABLE annotations ADD COLUMN view_json TEXT;')
    }
  }

  // Additive migration: nullable `source_folder` on assessments, the source folder a scan found the
  // visit in (guide §1: several source folders). Added once: the visits a scan of the old single data
  // folder (`root_folder`) would find are tagged with it there and then, so they stay visible with no
  // rescan (M4). Imported and added-from-disk visits stay untagged, and so always shown (M6).
  if (tableExists(rawDb, 'assessments')) {
    const assessmentColumns = rowsFromExec(rawDb.exec('PRAGMA table_info(assessments)')) as { name: string }[]
    if (!assessmentColumns.some((c) => c.name === 'source_folder')) {
      rawDb.run('ALTER TABLE assessments ADD COLUMN source_folder TEXT;')
      tagVisitsOfOldDataFolder(rawDb)
    }
  }

  // Additive migration: nullable `missing` on recordings (file gone from its source folder) and on
  // assessments (visit folder gone): 'missing', or 'kept' once the user chose Keep (missingFiles.ts).
  // Stored, so Keep is remembered. Before any rebuildTable() of recordings below, like the others.
  for (const table of ['recordings', 'assessments']) {
    if (!tableExists(rawDb, table)) continue
    const cols = rowsFromExec(rawDb.exec(`PRAGMA table_info(${table})`)) as { name: string }[]
    if (!cols.some((c) => c.name === 'missing')) {
      rawDb.run(`ALTER TABLE ${table} ADD COLUMN missing TEXT CHECK (missing IN ('missing','kept') OR missing IS NULL);`)
    }
    // The drive the file or folder was last seen on (N7, missingFiles.ts).
    if (!cols.some((c) => c.name === 'volume')) rawDb.run(`ALTER TABLE ${table} ADD COLUMN volume TEXT;`)
  }

  // Additive migration (N5): `patient_by_user` on assessments, 1 once the user filed the visit under a
  // patient of their choice (compare's "Add"), so a scan doesn't move it back to its folder's patient.
  // Visits moved before this column existed carry no mark and can't be told apart.
  if (tableExists(rawDb, 'assessments')) {
    const cols = rowsFromExec(rawDb.exec('PRAGMA table_info(assessments)')) as { name: string }[]
    if (!cols.some((c) => c.name === 'patient_by_user')) rawDb.run('ALTER TABLE assessments ADD COLUMN patient_by_user INTEGER;')
  }

  // Additive migration: nullable `added_at` on playlist_items, backing the
  // "NEW" badge for items inserted by a rescan of an already-linked folder.
  // A plain ADD COLUMN (nullable, no default) is enough -- no rebuild.
  if (tableExists(rawDb, 'playlist_items')) {
    const playlistItemsColumns = rowsFromExec(rawDb.exec('PRAGMA table_info(playlist_items)')) as { name: string }[]
    if (!playlistItemsColumns.some((c) => c.name === 'added_at')) {
      rawDb.run('ALTER TABLE playlist_items ADD COLUMN added_at TEXT;')
    }
  }

  // Additive migration: nullable `source` on recordings, distinguishing a
  // saved frame capture ('capture') from an imported/scanned recording
  // (NULL) -- backs the gold CAPTURE badge and lets a capture be library-
  // tracked at save time instead of only after the next scan (AD-8). A
  // plain ADD COLUMN is enough -- no rebuild.
  if (tableExists(rawDb, 'recordings')) {
    const recordingsColumns = rowsFromExec(rawDb.exec('PRAGMA table_info(recordings)')) as { name: string }[]
    if (!recordingsColumns.some((c) => c.name === 'source')) {
      rawDb.run("ALTER TABLE recordings ADD COLUMN source TEXT CHECK (source IN ('capture','converted') OR source IS NULL);")
    }
  }

  // Phase 1 created `recordings.assessment_id` as NOT NULL; Phase 2 needs it
  // nullable (for recordings added only via a playlist's linked folder, not
  // part of any patient assessment). SQLite can't drop a NOT NULL constraint
  // in place, so rebuild the table when an older schema is detected.
  const columns = rowsFromExec(rawDb.exec('PRAGMA table_info(recordings)')) as { name: string; notnull: number }[]
  const assessmentIdCol = columns.find((c) => c.name === 'assessment_id')
  if (assessmentIdCol && assessmentIdCol.notnull === 1) {
    rebuildTable(rawDb, 'recordings', RECORDINGS_COLUMNS)
  }

  // The Converter's 'converted' source (green CONVERTED badge, guide §17) is
  // newer than the CHECK on `recordings.source`; SQLite can't alter a CHECK in
  // place, so rebuild the table when the stored definition doesn't allow it.
  // Copied by explicit column list (not SELECT *), so column order can't misalign.
  const recordingsSql = rowsFromExec(rawDb.exec("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'recordings'")) as { sql: string }[]
  if (recordingsSql[0] && /source/i.test(recordingsSql[0].sql) && !recordingsSql[0].sql.includes("'converted'")) {
    const cols = (rowsFromExec(rawDb.exec('PRAGMA table_info(recordings)')) as { name: string }[]).map((c) => c.name).join(', ')
    rawDb.run('ALTER TABLE recordings RENAME TO recordings_source_tmp;')
    rawDb.run(`CREATE TABLE recordings ${RECORDINGS_COLUMNS};`)
    rawDb.run(`INSERT INTO recordings (${cols}) SELECT ${cols} FROM recordings_source_tmp;`)
    rawDb.run('DROP TABLE recordings_source_tmp;')
  }

  // Renaming `recordings` above (just now, or in an earlier run of a buggy
  // version of this same migration) makes SQLite silently rewrite any OTHER
  // table's foreign-key clause that pointed at `recordings` to point at its
  // temporary name instead — which no longer exists once that name is
  // dropped. Repair any table left referencing a table that doesn't exist.
  if (hasDanglingForeignKey(rawDb, 'video_notes')) rebuildTable(rawDb, 'video_notes', VIDEO_NOTES_COLUMNS)
  if (hasDanglingForeignKey(rawDb, 'playlist_items')) rebuildTable(rawDb, 'playlist_items', PLAYLIST_ITEMS_COLUMNS)
  if (hasDanglingForeignKey(rawDb, 'annotations')) rebuildTable(rawDb, 'annotations', ANNOTATIONS_COLUMNS)

  // Last: a rebuild above drops the table's indexes with the old table.
  createIndexes(rawDb)
}

/** M4: tags each visit a scan of the old data folder would find with that folder. */
function tagVisitsOfOldDataFolder(rawDb: SqlJsDatabase, platform: string = process.platform): void {
  if (!tableExists(rawDb, 'settings')) return
  const root = (rowsFromExec(rawDb.exec("SELECT value FROM settings WHERE key = 'root_folder'")) as { value: string | null }[])[0]?.value
  if (!root) return
  const visits = rowsFromExec(rawDb.exec('SELECT id, folder_path FROM assessments')) as { id: number; folder_path: string }[]
  const tag = rawDb.prepare('UPDATE assessments SET source_folder = ? WHERE id = ?')
  try {
    for (const visit of visits) {
      if (scannableUnder(root, visit.folder_path, platform)) tag.run([root, visit.id])
    }
  } finally {
    tag.free()
  }
}

// Foreign keys and lookup columns (CR-49). `file_path COLLATE NOCASE` serves the case-insensitive
// path lookup (CR-50); not UNIQUE, since a library may already hold two rows differing only in case.
const INDEXES: [name: string, table: string, columns: string][] = [
  ['idx_assessments_patient', 'assessments', 'patient_id'],
  ['idx_recordings_assessment', 'recordings', 'assessment_id'],
  ['idx_recordings_path_nocase', 'recordings', 'file_path COLLATE NOCASE'],
  ['idx_video_notes_recording', 'video_notes', 'recording_id'],
  ['idx_playlist_items_playlist', 'playlist_items', 'playlist_id, parent_group_id'],
  ['idx_playlist_items_parent', 'playlist_items', 'parent_group_id'],
  ['idx_playlist_items_recording', 'playlist_items', 'recording_id'],
  ['idx_marks_ref', 'marks', 'kind, ref_id']
]

function createIndexes(rawDb: SqlJsDatabase): void {
  for (const [name, table, columns] of INDEXES) {
    if (tableExists(rawDb, table)) rawDb.run(`CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${columns});`)
  }
}

