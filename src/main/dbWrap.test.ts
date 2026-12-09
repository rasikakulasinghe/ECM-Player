import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import initSqlJs, { type Database as SqlJsDatabase, type SqlJsStatic } from 'sql.js'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { writeDbFileAtomic } from './dbFile'
import { ASYNC_TRANSACTION_MESSAGE, PersistFailedError, wrap, type Db } from './dbWrap'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

let raw: SqlJsDatabase
let persisted: Uint8Array[]
let db: Db

function count(): number {
  return Number(raw.exec('SELECT count(*) FROM t')[0].values[0][0])
}

beforeEach(() => {
  raw = new SQL.Database()
  raw.run('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)')
  persisted = []
  db = wrap(raw, () => persisted.push(raw.export()))
})

describe('wrap', () => {
  it('persists after every write outside a transaction', () => {
    const info = db.prepare('INSERT INTO t (v) VALUES (?)').run('a')
    expect(info.lastInsertRowid).toBe(1)
    db.exec("INSERT INTO t (v) VALUES ('b')")
    expect(persisted).toHaveLength(2)
  })
})

describe('transaction', () => {
  it('commits and persists once for several writes', () => {
    const result = db.transaction(() => {
      db.prepare('INSERT INTO t (v) VALUES (?)').run('a')
      db.prepare('INSERT INTO t (v) VALUES (?)').run('b')
      return 'done'
    })
    expect(result).toBe('done')
    expect(count()).toBe(2)
    expect(persisted).toHaveLength(1)
  })

  it('rolls back and does not persist when the callback throws after 2 writes', () => {
    db.prepare('INSERT INTO t (v) VALUES (?)').run('before')
    const bytesBefore = persisted[persisted.length - 1]
    const persistCount = persisted.length

    expect(() =>
      db.transaction(() => {
        db.prepare('INSERT INTO t (v) VALUES (?)').run('x')
        db.prepare('INSERT INTO t (v) VALUES (?)').run('y')
        throw new Error('boom')
      })
    ).toThrow('boom')

    expect(count()).toBe(1)
    expect(persisted).toHaveLength(persistCount)
    expect(persisted[persisted.length - 1]).toBe(bytesBefore)
    // The connection is usable again (no transaction left open).
    db.prepare('INSERT INTO t (v) VALUES (?)').run('after')
    expect(count()).toBe(2)
  })

  it('nested calls join the outer transaction', () => {
    db.transaction(() => {
      db.prepare('INSERT INTO t (v) VALUES (?)').run('outer')
      db.transaction(() => {
        db.prepare('INSERT INTO t (v) VALUES (?)').run('inner')
      })
    })
    expect(count()).toBe(2)
    expect(persisted).toHaveLength(1)

    expect(() =>
      db.transaction(() => {
        db.prepare('INSERT INTO t (v) VALUES (?)').run('outer2')
        db.transaction(() => {
          db.prepare('INSERT INTO t (v) VALUES (?)').run('inner2')
          throw new Error('inner failed')
        })
      })
    ).toThrow('inner failed')
    expect(count()).toBe(2)
    expect(persisted).toHaveLength(1)
  })

  it('rolls back and throws when the callback returns a Promise', () => {
    expect(() =>
      db.transaction(() => {
        db.prepare('INSERT INTO t (v) VALUES (?)').run('a')
        return Promise.resolve(1)
      })
    ).toThrow(ASYNC_TRANSACTION_MESSAGE)
    expect(count()).toBe(0)
    expect(persisted).toHaveLength(0)
  })

  it('refuses an async callback before running any of it', async () => {
    let ran = false
    expect(() =>
      db.transaction(async () => {
        ran = true
        await Promise.resolve()
        db.prepare('INSERT INTO t (v) VALUES (?)').run('late')
      })
    ).toThrow(ASYNC_TRANSACTION_MESSAGE)
    await Promise.resolve()
    expect(ran).toBe(false)
    expect(count()).toBe(0)
  })

  it('propagates a persist failure after commit', () => {
    const failing = wrap(raw, () => {
      throw new Error('disk full')
    })
    expect(() => failing.transaction(() => failing.prepare('INSERT INTO t (v) VALUES (?)').run('a'))).toThrow(PersistFailedError)
  })
})

describe('transaction + atomic file persist (V-7)', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ecm-dbwrap-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('a throw partway through leaves the persisted bytes unchanged', () => {
    const file = join(dir, 'ecm-player.sqlite')
    const fileDb = wrap(raw, () => writeDbFileAtomic(file, raw.export()))
    fileDb.prepare('INSERT INTO t (v) VALUES (?)').run('kept')
    const onDisk = readFileSync(file)

    expect(() =>
      fileDb.transaction(() => {
        fileDb.prepare('INSERT INTO t (v) VALUES (?)').run('x')
        fileDb.prepare('INSERT INTO t (v) VALUES (?)').run('y')
        throw new Error('boom')
      })
    ).toThrow('boom')

    expect(readFileSync(file).equals(onDisk)).toBe(true)
    const reopened = new SQL.Database(readFileSync(file))
    expect(reopened.exec('SELECT v FROM t')[0].values).toEqual([['kept']])
  })
})

describe('failed persist (E-63)', () => {
  let failing: boolean
  let flushed: number[]
  beforeEach(() => {
    failing = false
    flushed = []
    db = wrap(raw, () => {
      if (failing) throw new Error('disk full')
      flushed.push(count())
    })
  })

  it('keeps the row in memory, throws PersistFailedError and marks dirty', () => {
    failing = true
    expect(() => db.prepare('INSERT INTO t (v) VALUES (?)').run('a')).toThrow(PersistFailedError)
    expect(count()).toBe(1)
    expect(db.isDirty()).toBe(true)
  })

  it('writes both rows on the next successful write and clears dirty', () => {
    failing = true
    expect(() => db.prepare('INSERT INTO t (v) VALUES (?)').run('a')).toThrow(PersistFailedError)
    failing = false
    db.prepare('INSERT INTO t (v) VALUES (?)').run('b')
    expect(flushed).toEqual([2])
    expect(db.isDirty()).toBe(false)
  })

  it('flush() retries, and is a no-op when clean', () => {
    db.flush()
    expect(flushed).toEqual([])
    failing = true
    expect(() => db.exec("INSERT INTO t (v) VALUES ('a')")).toThrow(PersistFailedError)
    expect(() => db.flush()).toThrow(PersistFailedError)
    failing = false
    db.flush()
    expect(flushed).toEqual([1])
    expect(db.isDirty()).toBe(false)
  })

  it('a failed COMMIT persist keeps the committed rows and marks dirty', () => {
    failing = true
    expect(() =>
      db.transaction(() => {
        db.prepare('INSERT INTO t (v) VALUES (?)').run('a')
        db.prepare('INSERT INTO t (v) VALUES (?)').run('b')
      })
    ).toThrow(PersistFailedError)
    expect(count()).toBe(2)
    expect(db.isDirty()).toBe(true)
    failing = false
    db.flush()
    expect(flushed).toEqual([2])
  })
})
