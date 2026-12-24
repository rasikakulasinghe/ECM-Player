import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, readdirSync, rmSync, statSync, writeSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import type { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js'

// Electron-free so it can be unit-tested in node.
//
// Layout next to the library file `<path>`:
//   <path>.tmp              -- a persist in progress; promoted at load when it is a valid database (E-62, F1)
//   <path>.bak              -- the previous persist (always exactly one behind)
//   <path>.corrupt-<ts>     -- a damaged file set aside at load; never deleted
//   <path>.unread-<ts>      -- a `.tmp` that could not be read at load (N4), maybe the newest write; never deleted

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
      while (offset < bytes.length) {
        const n = writeSync(fd, bytes, offset, bytes.length - offset)
        // A zero-byte write would otherwise loop forever (F16).
        if (n <= 0) throw new Error(`Short write to ${path}`)
        offset += n
      }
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
      // Best effort; a stale .tmp is overwritten next time. At load, a .tmp that opens as a valid
      // database is promoted (F1) -- never this one: a failed write leaves no valid database behind.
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

/**
 * The persist step for one library file. With `unreadTmp` (see `loadDbFile`), the `.tmp` found at load is
 * still in place because something blocked its rename: it is moved aside before anything is written, and
 * while that fails nothing is saved (the caller keeps the change in memory and retries) -- so it is never
 * overwritten, and never deleted as the leftover of a failed write (N4).
 */
export function createDbFileWriter(path: string, unreadTmp: boolean, io: DbFileIo = nodeDbFileIo): (bytes: Uint8Array) => void {
  let pending = unreadTmp
  return (bytes) => {
    if (pending) {
      setAside(`${path}.tmp`, path, 'unread', io.rename)
      pending = false
    }
    writeDbFileAtomic(path, bytes, io)
  }
}

export interface DbRecovery {
  /**
   * 'backup': the previous persist was loaded. 'fresh': nothing usable was found; the library starts empty.
   * 'unread': the main file loaded, but a newer save next to it could not be read (N4).
   */
  kind: 'backup' | 'fresh' | 'unread'
  /** Where the damaged or unread file was kept (null when the main file was simply missing, or it is still blocked). */
  corruptPath: string | null
  /** 'backup' and 'fresh': a newer save could not be read either; where it was kept (null while its rename is blocked). */
  unread?: { keptPath: string | null }
}

export interface LoadedDb {
  db: SqlJsDatabase
  recovery: DbRecovery | null
  /** An unread `.tmp` is still in place: pass it to `createDbFileWriter`, which moves it before the first save (N4). */
  unreadTmp: boolean
  /** The main file is not what was loaded: save at once, or this start's library exists only in the files beside it. */
  needsSave: boolean
}

type OpenResult = { state: 'missing' } | { state: 'bad' } | { state: 'ok'; db: SqlJsDatabase }

/**
 * Opens `file` and proves it is a usable database (sql.js only notices garbage bytes on the first query).
 * A read error (e.g. the file is briefly locked) is thrown, not treated as damage, so a healthy
 * library is never set aside just because it couldn't be read this moment.
 */
function openChecked(SQL: SqlJsStatic, file: string, read: (file: string) => Uint8Array): OpenResult {
  if (!existsSync(file)) return { state: 'missing' }
  if (statSync(file).size === 0) return { state: 'bad' }
  const bytes = read(file)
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

/** Renames a file to `<mainPath>.<label>-<ts>` (suffixed if taken) and returns the new path; null when it is not there any more. */
function setAside(file: string, mainPath: string, label: 'corrupt' | 'unread', rename: DbFileIo['rename'] = renameSync): string | null {
  if (!existsSync(file)) return null
  const base = `${mainPath}.${label}-${timestamp()}`
  let target = base
  for (let n = 2; existsSync(target); n++) target = `${base}-${n}`
  rename(file, target)
  return target
}

/**
 * Whether a save that could not be read is kept next to the library file at `path`, from this launch or an
 * earlier one: what it lists is unknown, so files that look orphaned may be its own.
 */
export function hasUnreadSave(path: string): boolean {
  return existsSync(`${path}.tmp`) || readdirSync(dirname(path)).some((name) => name.startsWith(`${basename(path)}.unread-`))
}

/** What `loadDbFile` does to files, injectable for tests. */
export interface LoadIo {
  read: (file: string) => Uint8Array
  rename: DbFileIo['rename']
  /** Blocks for `ms`: loading is synchronous, and happens once, before any window exists. */
  sleep: (ms: number) => void
}

export const nodeLoadIo: LoadIo = {
  read: readFileSync,
  rename: renameSync,
  sleep: (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

const TMP_READ_TRIES = 5
const TMP_READ_PAUSE_MS = 200

/**
 * Loads the library file at `path`, falling back to `.bak` and then to a fresh
 * database. Damaged files are renamed aside, never deleted. A leftover `.tmp` that opens as a valid
 * database is the newest write and is promoted to the main file first (F1). `recovery` is null when the
 * main file loaded normally, when a valid `.tmp` was promoted (nothing is lost, so no notice), or on a
 * first run (no file exists). A `.tmp` that can't be read is retried briefly; if it stays unreadable and
 * there is a main file, that is loaded and the `.tmp` is renamed aside, out of the way of the next save (N4).
 */
export function loadDbFile(SQL: SqlJsStatic, path: string, overrides: Partial<LoadIo> = {}): LoadedDb {
  const io: LoadIo = { ...nodeLoadIo, ...overrides }
  const open = (file: string): OpenResult => openChecked(SQL, file, io.read)
  const openPatiently = (file: string): OpenResult => {
    for (let tryNo = 1; ; tryNo++) {
      try {
        return open(file)
      } catch (err) {
        if (tryNo >= TMP_READ_TRIES) throw err
        io.sleep(TMP_READ_PAUSE_MS)
      }
    }
  }
  const bak = `${path}.bak`
  const tmp = `${path}.tmp`
  // E-62 / F1: persist writes and fsyncs .tmp before touching the main file, and a failed write
  // removes .tmp, so a .tmp that opens as a valid database is always the newest write. A crash
  // before the rotation (main still there) or between the two renames (no main) leaves it behind:
  // promote it rather than lose it, keeping the current main as .bak like a normal persist.
  let tmpDamaged = false
  let keptTmp: string | null = null
  let tmpUnread = false
  let unreadTmp = false
  let unreadKeptAt: string | null = null
  if (existsSync(tmp)) {
    const hadMain = existsSync(path)
    let pending: OpenResult
    try {
      pending = openPatiently(tmp)
    } catch (err) {
      // Unreadable this moment (e.g. locked by antivirus): with a main file there, load that as before
      // F1 rather than refuse to start; without one, a read error still stops the load.
      if (!hadMain) throw err
      // It may be the newest write, so it is kept -- but not under a name the next save would write to.
      tmpUnread = true
      try {
        unreadKeptAt = setAside(tmp, path, 'unread', io.rename)
      } catch {
        // Blocked too: `createDbFileWriter` tries again before each save, and doesn't save until it works.
        unreadTmp = true
      }
      pending = { state: 'missing' }
    }
    if (pending.state === 'ok') {
      let promoted = false
      try {
        if (hadMain) io.rename(path, bak)
        io.rename(tmp, path)
        promoted = true
      } catch {
        // Loaded anyway; the save that follows writes the main file.
      }
      return { db: pending.db, recovery: null, unreadTmp: false, needsSave: !promoted }
    }
    if (pending.state === 'bad' && !hadMain) {
      // It may hold the only copy of the latest write: keep it for recovery (CR-38).
      tmpDamaged = true
      keptTmp = setAside(tmp, path, 'corrupt')
    }
  }
  if (!tmpUnread) {
    try {
      rmSync(tmp, { force: true })
    } catch {
      // A leftover from an interrupted persist; harmless if it stays.
    }
  }

  const main = open(path)
  if (main.state === 'ok') return { db: main.db, recovery: tmpUnread ? { kind: 'unread', corruptPath: unreadKeptAt } : null, unreadTmp, needsSave: false }

  let corruptPath: string | null = main.state === 'bad' ? setAside(path, path, 'corrupt') : keptTmp

  const unread = tmpUnread ? { unread: { keptPath: unreadKeptAt } } : {}
  const backup = open(bak)
  if (backup.state === 'ok') return { db: backup.db, recovery: { kind: 'backup', corruptPath, ...unread }, unreadTmp, needsSave: true }
  if (backup.state === 'bad') {
    const keptBak = setAside(bak, path, 'corrupt')
    corruptPath = corruptPath ?? keptBak
  }

  const fresh = new SQL.Database()
  // First run (nothing on disk at all) is not a recovery.
  if (main.state === 'missing' && backup.state === 'missing' && !tmpDamaged) return { db: fresh, recovery: null, unreadTmp, needsSave: true }
  return { db: fresh, recovery: { kind: 'fresh', corruptPath, ...unread }, unreadTmp, needsSave: true }
}
