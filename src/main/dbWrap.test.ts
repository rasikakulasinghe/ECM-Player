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

  it('a persist failure after commit is reported, not thrown (N3)', () => {
    const errors: unknown[] = []
    const failing = wrap(
      raw,
      () => {
        throw new Error('disk full')
      },
      (err) => errors.push(err)
    )
    expect(failing.transaction(() => failing.prepare('INSERT INTO t (v) VALUES (?)').run('a').lastInsertRowid)).toBe(1)
    expect(errors).toEqual([expect.any(PersistFailedError)])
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

describe('failed persist (E-63, N3)', () => {
  let failing: boolean
  let flushed: number[]
  let reported: unknown[]
  beforeEach(() => {
    failing = false
    flushed = []
    reported = []
    db = wrap(
      raw,
      () => {
        if (failing) throw new Error('disk full')
        flushed.push(count())
      },
      (err) => reported.push(err)
    )
  })

  it('a write counts as made: it returns normally, is reported and marks dirty', () => {
    failing = true
    expect(db.prepare('INSERT INTO t (v) VALUES (?)').run('a')).toEqual({ lastInsertRowid: 1 })
    expect(count()).toBe(1)
    expect(db.isDirty()).toBe(true)
    expect(reported).toEqual([expect.any(PersistFailedError)])
  })

  it('a real database error is still thrown, and is not reported as a failed save', () => {
    failing = true
    expect(() => db.prepare('INSERT INTO t (id, v) VALUES (1, ?), (1, ?)').run('a', 'b')).toThrow()
    expect(count()).toBe(0)
    expect(db.isDirty()).toBe(false)
    expect(reported).toEqual([])
  })

  it('writes both rows on the next successful write and clears dirty', () => {
    failing = true
    db.prepare('INSERT INTO t (v) VALUES (?)').run('a')
    failing = false
    db.prepare('INSERT INTO t (v) VALUES (?)').run('b')
    expect(flushed).toEqual([2])
    expect(db.isDirty()).toBe(false)
  })

  it('flush() retries, throws when it fails again, and is a no-op when clean', () => {
    db.flush()
    expect(flushed).toEqual([])
    failing = true
    db.exec("INSERT INTO t (v) VALUES ('a')")
    expect(() => db.flush()).toThrow(PersistFailedError)
    failing = false
    db.flush()
    expect(flushed).toEqual([1])
    expect(db.isDirty()).toBe(false)
  })

  it('a failed COMMIT persist keeps the committed rows and marks dirty', () => {
    failing = true
    const result = db.transaction(() => {
      db.prepare('INSERT INTO t (v) VALUES (?)').run('a')
      db.prepare('INSERT INTO t (v) VALUES (?)').run('b')
      return 'done'
    })
    expect(result).toBe('done')
    expect(count()).toBe(2)
    expect(db.isDirty()).toBe(true)
    failing = false
    db.flush()
    expect(flushed).toEqual([2])
  })
})
