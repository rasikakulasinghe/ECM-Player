import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import initSqlJs, { type Database as SqlJsDatabase } from 'sql.js'
import { createDbFileWriter, hasUnreadSave, loadDbFile, type DbRecovery } from './dbFile'
import { wrap, type Db } from './dbWrap'
import { createTables, migrate } from './dbSchema'
import { createPersistRetry } from './persistRetry'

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
let writeDbFile: ((bytes: Uint8Array) => void) | null = null
let startupRecovery: DbRecovery | null = null

function persist(): void {
  if (!rawDb || !writeDbFile) return
  writeDbFile(rawDb.export())
}

let onSaveFailing: (failing: boolean) => void = () => {}
const persistRetry = createPersistRetry({
  isDirty: () => !!db && db.isDirty(),
  flush: () => db?.flush(),
  onFailingChange: (failing) => onSaveFailing(failing)
})

/** N3: true while changes are in memory but can't be saved to disk (they are retried until saved). */
export function isSaveFailing(): boolean {
  return persistRetry.isFailing()
}

/** Told whenever `isSaveFailing()` changes. */
export function setSaveFailingListener(listener: (failing: boolean) => void): void {
  onSaveFailing = listener
}

/** What load-time recovery did, if anything (shown to the user once the window is up). */
export function getStartupRecovery(): DbRecovery | null {
  return startupRecovery
}

const libraryFile = (): string => join(app.getPath('userData'), 'ecm-player.sqlite')

/** True while a save that could not be read is kept next to the library file (see `hasUnreadSave`). */
export function isUnreadSaveKept(): boolean {
  return hasUnreadSave(libraryFile())
}

export async function initDb(): Promise<void> {
  if (db) return

  const SQL = await initSqlJs({
    locateFile: () => require.resolve('sql.js/dist/sql-wasm.wasm')
  })

  mkdirSync(app.getPath('userData'), { recursive: true })
  const dbFilePath = libraryFile()

  const loaded = loadDbFile(SQL, dbFilePath)
  rawDb = loaded.db
  startupRecovery = loaded.recovery
  writeDbFile = createDbFileWriter(dbFilePath, loaded.unreadTmp)
  rawDb.run('PRAGMA foreign_keys = ON;')

  createTables(rawDb)

  db = wrap(rawDb, persist, (err) => {
    console.error('[db] save failed, will retry:', err)
    persistRetry.failed()
  })
  migrate(rawDb, db, loaded.needsSave) // saves only when there is something new to save (N6)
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
