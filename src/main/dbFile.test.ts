import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createDbFileWriter, hasUnreadSave, loadDbFile, nodeDbFileIo, writeDbFileAtomic } from './dbFile'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

let dir: string
let main: string
let bak: string
let tmp: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ecm-dbfile-'))
  main = join(dir, 'ecm-player.sqlite')
  bak = `${main}.bak`
  tmp = `${main}.tmp`
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** A valid database file holding one marker row. */
function dbBytes(marker: string): Uint8Array {
  const db = new SQL.Database()
  db.run('CREATE TABLE m (v TEXT)')
  db.run('INSERT INTO m (v) VALUES (?)', [marker])
  const bytes = db.export()
  db.close()
  return bytes
}

function markerOf(db: { exec: (sql: string) => { values: unknown[][] }[] }): unknown {
  return db.exec('SELECT v FROM m')[0]?.values[0]?.[0]
}

function corruptFiles(): string[] {
  return readdirSync(dir).filter((f) => f.startsWith('ecm-player.sqlite.corrupt-'))
}

describe('writeDbFileAtomic', () => {
  it('normal persist: main = new bytes, .bak = previous bytes, no .tmp left', () => {
    const first = dbBytes('one')
    const second = dbBytes('two')
    writeDbFileAtomic(main, first)
    expect(existsSync(bak)).toBe(false)
    writeDbFileAtomic(main, second)
    expect(readFileSync(main).equals(Buffer.from(second))).toBe(true)
    expect(readFileSync(bak).equals(Buffer.from(first))).toBe(true)
    expect(existsSync(tmp)).toBe(false)
  })

  it('persist failing mid-write leaves main unchanged, removes .tmp, and propagates', () => {
    const good = dbBytes('good')
    writeDbFileAtomic(main, good)
    const failingIo = {
      writeAndSync(path: string, bytes: Uint8Array) {
        writeFileSync(path, bytes.subarray(0, 10)) // partial write…
        throw new Error('ENOSPC: no space left on device') // …then the disk fills up
      }
    }
    expect(() => writeDbFileAtomic(main, dbBytes('new'), { ...nodeDbFileIo, ...failingIo })).toThrow('ENOSPC')
    expect(readFileSync(main).equals(Buffer.from(good))).toBe(true)
    expect(existsSync(tmp)).toBe(false)
  })

  it('a failed final rename puts the previous file back as main', () => {
    const good = dbBytes('good')
    writeDbFileAtomic(main, good)
    const io = {
      ...nodeDbFileIo,
      rename(from: string, to: string) {
        if (from === tmp) throw new Error('EPERM: operation not permitted')
        renameSync(from, to)
      }
    }
    expect(() => writeDbFileAtomic(main, dbBytes('new'), io)).toThrow('EPERM')
    expect(readFileSync(main).equals(Buffer.from(good))).toBe(true)
  })

  it('a failed rotation to .bak leaves main unchanged and removes .tmp', () => {
    const good = dbBytes('good')
    writeDbFileAtomic(main, good)
    const io = {
      ...nodeDbFileIo,
      rename(from: string, to: string) {
        if (from === main) throw new Error('EBUSY: resource busy')
        renameSync(from, to)
      }
    }
    expect(() => writeDbFileAtomic(main, dbBytes('new'), io)).toThrow('EBUSY')
    expect(readFileSync(main).equals(Buffer.from(good))).toBe(true)
    expect(existsSync(tmp)).toBe(false)
  })
})

describe('loadDbFile', () => {
  it('first run (no main, no .bak): fresh DB, no recovery', () => {
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery).toBeNull()
    expect(db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")).toEqual([])
    expect(corruptFiles()).toEqual([])
  })

  it('valid main: loads it, no recovery', () => {
    writeFileSync(main, dbBytes('main'))
    writeFileSync(bak, dbBytes('bak'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery).toBeNull()
    expect(markerOf(db)).toBe('main')
  })

  it('crash between rotations (main missing, .bak valid): loads .bak', () => {
    writeFileSync(bak, dbBytes('bak'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery).toEqual({ kind: 'backup', corruptPath: null })
    expect(markerOf(db)).toBe('bak')
  })

  it('corrupt main with a valid .bak: main set aside as .corrupt-<ts>, .bak loaded', () => {
    const garbage = Buffer.from('this is definitely not a sqlite database file '.repeat(200))
    writeFileSync(main, garbage)
    writeFileSync(bak, dbBytes('bak'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery?.kind).toBe('backup')
    expect(markerOf(db)).toBe('bak')
    expect(existsSync(main)).toBe(false)
    expect(recovery?.corruptPath).toMatch(/ecm-player\.sqlite\.corrupt-/)
    expect(readFileSync(recovery!.corruptPath!).equals(garbage)).toBe(true)
  })

  it('truncated main (valid header, missing pages) is treated as damaged', () => {
    const big = new SQL.Database()
    big.run('CREATE TABLE m (v TEXT)')
    for (let i = 0; i < 500; i++) big.run('INSERT INTO m (v) VALUES (?)', ['x'.repeat(200)])
    const bytes = big.export()
    writeFileSync(main, bytes.subarray(0, Math.floor(bytes.length / 2)))
    writeFileSync(bak, dbBytes('bak'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery?.kind).toBe('backup')
    expect(markerOf(db)).toBe('bak')
    expect(corruptFiles()).toHaveLength(1)
  })

  it('zero-byte main is treated as damaged', () => {
    writeFileSync(main, '')
    writeFileSync(bak, dbBytes('bak'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery?.kind).toBe('backup')
    expect(recovery?.corruptPath).toBeTruthy()
    expect(markerOf(db)).toBe('bak')
    expect(corruptFiles()).toHaveLength(1)
  })

  it('both damaged: each set aside, fresh DB, notice names a kept file', () => {
    writeFileSync(main, Buffer.from('garbage main '.repeat(100)))
    writeFileSync(bak, '')
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery?.kind).toBe('fresh')
    expect(recovery?.corruptPath && existsSync(recovery.corruptPath)).toBe(true)
    expect(corruptFiles()).toHaveLength(2)
    expect(existsSync(main)).toBe(false)
    expect(existsSync(bak)).toBe(false)
    expect(db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")).toEqual([])
  })

  it('damaged main and no .bak: set aside, fresh DB', () => {
    writeFileSync(main, Buffer.from('garbage '.repeat(100)))
    const { recovery } = loadDbFile(SQL, main)
    expect(recovery?.kind).toBe('fresh')
    expect(recovery?.corruptPath).toMatch(/ecm-player\.sqlite\.corrupt-/)
    expect(corruptFiles()).toHaveLength(1)
  })

  it('a leftover .tmp from an interrupted persist is ignored and removed', () => {
    writeFileSync(main, dbBytes('main'))
    writeFileSync(tmp, Buffer.from('half written'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery).toBeNull()
    expect(markerOf(db)).toBe('main')
    expect(existsSync(tmp)).toBe(false)
  })

  it('crash between the two renames (main missing, valid .tmp): .tmp promoted to main, no recovery', () => {
    writeFileSync(bak, dbBytes('bak'))
    writeFileSync(tmp, dbBytes('newest'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery).toBeNull()
    expect(markerOf(db)).toBe('newest')
    expect(existsSync(tmp)).toBe(false)
    expect(markerOf(loadDbFile(SQL, main).db)).toBe('newest')
  })

  it('crash after .tmp was fsynced but before rotation (main + valid .tmp): .tmp promoted, main kept as .bak (F1)', () => {
    writeFileSync(bak, dbBytes('older'))
    writeFileSync(main, dbBytes('main'))
    writeFileSync(tmp, dbBytes('newest'))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery).toBeNull()
    expect(markerOf(db)).toBe('newest')
    expect(existsSync(tmp)).toBe(false)
    expect(markerOf(loadDbFile(SQL, main).db)).toBe('newest')
    expect(markerOf(new SQL.Database(readFileSync(bak)))).toBe('main')
  })

  /** `.tmp` can't be read (locked); `reads` counts the tries. */
  function lockedTmpIo(rename = renameSync): { reads: () => number; io: { read: (file: string) => Uint8Array; rename: typeof renameSync; sleep: () => void } } {
    let reads = 0
    return {
      reads: () => reads,
      io: {
        read: (file) => {
          if (file !== tmp) return readFileSync(file)
          reads++
          throw Object.assign(new Error('locked'), { code: 'EBUSY' })
        },
        rename,
        sleep: () => {}
      }
    }
  }
  const unreadFiles = (): string[] => readdirSync(dir).filter((f) => f.startsWith('ecm-player.sqlite.unread-'))

  it('valid main with an unreadable .tmp: main loads, and .tmp is moved aside so no save can overwrite it (F1, N4)', () => {
    writeFileSync(main, dbBytes('main'))
    writeFileSync(tmp, dbBytes('newest'))
    const locked = lockedTmpIo()
    const { db, recovery, unreadTmp } = loadDbFile(SQL, main, locked.io)
    expect(locked.reads()).toBeGreaterThan(1)
    expect(markerOf(db)).toBe('main')
    expect(unreadTmp).toBe(false)
    expect(existsSync(tmp)).toBe(false)
    expect(unreadFiles()).toHaveLength(1)
    expect(recovery).toEqual({ kind: 'unread', corruptPath: join(dir, unreadFiles()[0]) })

    createDbFileWriter(main, unreadTmp)(dbBytes('saved'))
    expect(markerOf(new SQL.Database(readFileSync(main)))).toBe('saved')
    expect(markerOf(new SQL.Database(readFileSync(join(dir, unreadFiles()[0]))))).toBe('newest')
  })

  it('a .tmp that can be read again after a moment is promoted as usual', () => {
    writeFileSync(main, dbBytes('main'))
    writeFileSync(tmp, dbBytes('newest'))
    let failures = 2
    const read = (file: string): Uint8Array => {
      if (file === tmp && failures-- > 0) throw Object.assign(new Error('locked'), { code: 'EBUSY' })
      return readFileSync(file)
    }
    const { db, recovery } = loadDbFile(SQL, main, { read, sleep: () => {} })
    expect(recovery).toBeNull()
    expect(markerOf(db)).toBe('newest')
  })

  it('unreadable .tmp whose rename is blocked too: nothing is saved over it until the rename works (N4)', () => {
    writeFileSync(main, dbBytes('main'))
    writeFileSync(tmp, dbBytes('newest'))
    let blocked = true
    const rename = (from: string, to: string): void => {
      if (blocked && from === tmp) throw Object.assign(new Error('EBUSY: locked'), { code: 'EBUSY' })
      renameSync(from, to)
    }
    const { db, unreadTmp } = loadDbFile(SQL, main, lockedTmpIo(rename as typeof renameSync).io)
    expect(markerOf(db)).toBe('main')
    expect(unreadTmp).toBe(true)

    const write = createDbFileWriter(main, unreadTmp, { ...nodeDbFileIo, rename })
    expect(() => write(dbBytes('one'))).toThrow('EBUSY')
    expect(() => write(dbBytes('two'))).toThrow('EBUSY')
    expect(markerOf(new SQL.Database(readFileSync(tmp)))).toBe('newest')
    expect(markerOf(new SQL.Database(readFileSync(main)))).toBe('main')

    blocked = false
    write(dbBytes('three'))
    expect(markerOf(new SQL.Database(readFileSync(main)))).toBe('three')
    expect(markerOf(new SQL.Database(readFileSync(join(dir, unreadFiles()[0]))))).toBe('newest')
  })

  it('unreadable .tmp and a damaged main: the recovery says where the unread save was kept too', () => {
    writeFileSync(main, 'garbage '.repeat(100))
    writeFileSync(bak, dbBytes('bak'))
    writeFileSync(tmp, dbBytes('newest'))
    const backup = loadDbFile(SQL, main, lockedTmpIo().io)
    expect(markerOf(backup.db)).toBe('bak')
    expect(backup.recovery).toEqual({ kind: 'backup', corruptPath: join(dir, corruptFiles()[0]), unread: { keptPath: join(dir, unreadFiles()[0]) } })

    rmSync(bak)
    writeFileSync(main, 'garbage '.repeat(100))
    writeFileSync(tmp, dbBytes('newest'))
    const blocked = (from: string, to: string): void => {
      if (from === tmp) throw new Error('EBUSY')
      renameSync(from, to)
    }
    const fresh = loadDbFile(SQL, main, lockedTmpIo(blocked as typeof renameSync).io)
    expect(fresh.recovery).toMatchObject({ kind: 'fresh', unread: { keptPath: null } })
  })

  it('hasUnreadSave: on every launch while one is kept or still in place, not for damaged files', () => {
    writeFileSync(main, dbBytes('main'))
    writeFileSync(`${main}.corrupt-x`, '')
    expect(hasUnreadSave(main)).toBe(false)
    writeFileSync(tmp, dbBytes('newest'))
    expect(hasUnreadSave(main)).toBe(true)
    loadDbFile(SQL, main, lockedTmpIo().io)
    expect(existsSync(tmp)).toBe(false)
    expect(hasUnreadSave(main)).toBe(true)
    expect(loadDbFile(SQL, main).recovery).toBeNull()
    expect(hasUnreadSave(main)).toBe(true)
  })

  it('no main and an unreadable .tmp: the read error still stops the load', () => {
    writeFileSync(tmp, dbBytes('newest'))
    expect(() => loadDbFile(SQL, main, lockedTmpIo().io)).toThrow('locked')
    expect(existsSync(tmp)).toBe(true)
  })

  it('main missing with a garbage .tmp: .tmp set aside, .bak used', () => {
    writeFileSync(bak, dbBytes('bak'))
    writeFileSync(tmp, Buffer.from('half written '.repeat(100)))
    const { db, recovery } = loadDbFile(SQL, main)
    expect(recovery?.kind).toBe('backup')
    expect(recovery?.corruptPath).toMatch(/ecm-player\.sqlite\.corrupt-/)
    expect(markerOf(db)).toBe('bak')
    expect(existsSync(tmp)).toBe(false)
    expect(corruptFiles()).toHaveLength(1)
  })

  it('only a damaged .tmp on disk: kept, and reported rather than read as a first run (CR-38)', () => {
    writeFileSync(tmp, Buffer.from('half written '.repeat(100)))
    const { recovery } = loadDbFile(SQL, main)
    expect(recovery?.kind).toBe('fresh')
    expect(recovery?.corruptPath).toMatch(/ecm-player\.sqlite\.corrupt-/)
    expect(corruptFiles()).toHaveLength(1)
  })
})

describe('needsSave (N6)', () => {
  it('is false when the main file is what was loaded, also after a leftover .tmp took its place', () => {
    writeFileSync(main, dbBytes('main'))
    expect(loadDbFile(SQL, main).needsSave).toBe(false)
    writeFileSync(tmp, dbBytes('newest'))
    expect(loadDbFile(SQL, main).needsSave).toBe(false)
  })
  it('is true when the newest save could not be put in place, or the backup or nothing was loaded', () => {
    expect(loadDbFile(SQL, main).needsSave).toBe(true)
    writeFileSync(bak, dbBytes('backup'))
    expect(loadDbFile(SQL, main).needsSave).toBe(true)
    writeFileSync(tmp, dbBytes('newest'))
    const blocked = loadDbFile(SQL, main, {
      rename: () => {
        throw new Error('EBUSY')
      }
    })
    expect(markerOf(blocked.db)).toBe('newest')
    expect(blocked.needsSave).toBe(true)
  })
})
