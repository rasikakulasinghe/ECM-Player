import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, statSync, writeSync } from 'node:fs'
import type { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js'

// Electron-free so it can be unit-tested in node.
//
// Layout next to the library file `<path>`:
//   <path>.tmp              -- a persist in progress; read back only when <path> is missing (E-62)
//   <path>.bak              -- the previous persist (always exactly one behind)
//   <path>.corrupt-<ts>     -- a damaged file set aside at load; never deleted

export interface DbFileIo {
  /** Writes `bytes` to `path` and fsyncs it before returning. */
  writeAndSync: (path: string, bytes: Uint8Array) => void
  rename: (from: string, to: string) => void
}

export const nodeDbFileIo: DbFileIo = {
  rename: renameSync,
  writeAndSync(path, bytes) {
    const fd = openSync(path, 'w')
    try {
      let offset = 0
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
}

/**
 * Replaces the library file without ever leaving it half-written: write
 * `.tmp` → fsync → rotate the current file to `.bak` → rename `.tmp` into
 * place. If writing `.tmp` fails, the current file is untouched.
 */
export function writeDbFileAtomic(path: string, bytes: Uint8Array, io: DbFileIo = nodeDbFileIo): void {
  const tmp = `${path}.tmp`
  const bak = `${path}.bak`
  try {
    io.writeAndSync(tmp, bytes)
  } catch (err) {
    try {
      rmSync(tmp, { force: true })
    } catch {
      // Best effort; a stale .tmp is ignored at load and overwritten next time.
    }
    throw err
  }
  const hadMain = existsSync(path)
  if (hadMain) {
    try {
      io.rename(path, bak)
    } catch (err) {
      try {
        rmSync(tmp, { force: true })
      } catch {
        // Best effort.
      }
      throw err
    }
  }
  try {
    io.rename(tmp, path)
  } catch (err) {
    // Put the previous file back so the next launch doesn't need recovery.
    if (hadMain) {
      try {
        io.rename(bak, path)
      } catch {
        // Load falls back to .bak anyway.
      }
    }
    throw err
  }
}

export interface DbRecovery {
  /** 'backup': the previous persist was loaded. 'fresh': nothing usable was found; the library starts empty. */
  kind: 'backup' | 'fresh'
  /** Where the damaged file was kept (null when the main file was simply missing). */
  corruptPath: string | null
}

export interface LoadedDb {
  db: SqlJsDatabase
  recovery: DbRecovery | null
}

type OpenResult = { state: 'missing' } | { state: 'bad' } | { state: 'ok'; db: SqlJsDatabase }

/**
 * Opens `file` and proves it is a usable database (sql.js only notices garbage bytes on the first query).
 * A read error (e.g. the file is briefly locked) is thrown, not treated as damage, so a healthy
 * library is never set aside just because it couldn't be read this moment.
 */
function openChecked(SQL: SqlJsStatic, file: string): OpenResult {
  if (!existsSync(file)) return { state: 'missing' }
  if (statSync(file).size === 0) return { state: 'bad' }
  const bytes = readFileSync(file)
  let db: SqlJsDatabase | null = null
  try {
    db = new SQL.Database(bytes)
    db.exec('SELECT count(*) FROM sqlite_master')
    const check = db.exec('PRAGMA integrity_check')
    if (check[0]?.values[0]?.[0] !== 'ok') throw new Error('integrity_check failed')
    return { state: 'ok', db }
  } catch {
    try {
      db?.close()
    } catch {
      // ignore
    }
    return { state: 'bad' }
  }
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

/** Renames a damaged file to `<mainPath>.corrupt-<ts>` (suffixed if taken) and returns the new path. */
function setAside(file: string, mainPath: string): string {
  const base = `${mainPath}.corrupt-${timestamp()}`
  let target = base
  for (let n = 2; existsSync(target); n++) target = `${base}-${n}`
  renameSync(file, target)
  return target
}

/**
 * Loads the library file at `path`, falling back to `.bak` and then to a fresh
 * database. Damaged files are renamed aside, never deleted. `recovery` is null
 * when the main file loaded normally, or on a first run (neither file exists).
 */
export function loadDbFile(SQL: SqlJsStatic, path: string): LoadedDb {
  const bak = `${path}.bak`
  const tmp = `${path}.tmp`
  // E-62: a crash between persist's two renames (main -> .bak, then .tmp -> main) leaves no main
  // file but a complete, fsynced .tmp holding the newest write. Promote it rather than lose it.
  let tmpDamaged = false
  let keptTmp: string | null = null
  if (!existsSync(path) && existsSync(tmp)) {
    const pending = openChecked(SQL, tmp)
    if (pending.state === 'ok') {
      try {
        renameSync(tmp, path)
      } catch {
        // Loaded anyway; the next persist writes the main file.
      }
      return { db: pending.db, recovery: null }
    }
    if (pending.state === 'bad') {
      // It may hold the only copy of the latest write: keep it for recovery (CR-38).
      tmpDamaged = true
      keptTmp = setAside(tmp, path)
    }
  }
  try {
    rmSync(tmp, { force: true })
  } catch {
    // A leftover from an interrupted persist; harmless if it stays.
  }

  const main = openChecked(SQL, path)
  if (main.state === 'ok') return { db: main.db, recovery: null }

  let corruptPath: string | null = main.state === 'bad' ? setAside(path, path) : keptTmp

  const backup = openChecked(SQL, bak)
  if (backup.state === 'ok') return { db: backup.db, recovery: { kind: 'backup', corruptPath } }
  if (backup.state === 'bad') {
    const keptBak = setAside(bak, path)
    corruptPath = corruptPath ?? keptBak
  }

  const fresh = new SQL.Database()
  // First run (nothing on disk at all) is not a recovery.
  if (main.state === 'missing' && backup.state === 'missing' && !tmpDamaged) return { db: fresh, recovery: null }
  return { db: fresh, recovery: { kind: 'fresh', corruptPath } }
}
