import type { Database as SqlJsDatabase } from 'sql.js'

// Electron-free so it can be unit-tested in node. `db.ts` wires it to the real
// database file; tests wire it to an in-memory sql.js database.

export interface Stmt {
  run: (...args: unknown[]) => { lastInsertRowid: number }
  get: (...args: unknown[]) => unknown
  all: (...args: unknown[]) => unknown[]
}

export interface Db {
  exec: (sql: string) => void
  prepare: (sql: string) => Stmt
  /**
   * Runs `fn` inside one BEGIN/COMMIT and persists once, after the commit. If
   * `fn` throws, everything it wrote is rolled back, nothing is persisted, and
   * the error is rethrown. `fn` must be synchronous: a callback that returns a
   * Promise is rolled back and throws (an `async` function is refused before
   * BEGIN, so none of its writes can land outside the transaction). A nested
   * call joins the outer one: its writes commit or roll back with the outer
   * transaction, so an outer callback must not swallow an inner failure.
   */
  transaction: <T>(fn: () => T) => T
  /**
   * True when memory holds changes the disk file does not (a persist failed).
   * A failed persist does not roll memory back (sql.js cannot export inside an
   * open transaction): the change is made, the write returns normally (N3), and
   * every later successful write or `flush()` writes it all out. Only then is
   * it safe to delete a file the previous version on disk still refers to.
   */
  isDirty: () => boolean
  /** Retries a pending persist. No-op when clean; throws `PersistFailedError` if it fails again. */
  flush: () => void
}

/** Thrown by `flush()` only: the changes are in memory but could not be written to disk; they are retried. */
export class PersistFailedError extends Error {
  constructor(cause?: unknown) {
    super('Saved in memory, not on disk. It will be retried.')
    this.name = 'PersistFailedError'
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause
  }
}

export function rowsFromExec(result: ReturnType<SqlJsDatabase['exec']>): Record<string, unknown>[] {
  if (result.length === 0) return []
  const { columns, values } = result[0]
  return values.map((row) => {
    const obj: Record<string, unknown> = {}
    columns.forEach((col, i) => {
      obj[col] = row[i]
    })
    return obj
  })
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

export const ASYNC_TRANSACTION_MESSAGE = 'db.transaction callback must be synchronous (it returned a Promise)'

/**
 * Wraps a sql.js database in the small better-sqlite3-like API the app uses.
 * `persist` is called after every write made outside a transaction, and once
 * per committed outermost transaction. When it fails after a write, the write
 * still counts as made (N3): `onPersistFailed` is told, and nothing is thrown,
 * so no caller can mistake it for a rollback.
 */
export function wrap(sqlDb: SqlJsDatabase, persist: () => void, onPersistFailed: (err: unknown) => void = () => {}): Db {
  let depth = 0
  let dirty = false

  // One place that sets and clears the flag. A write already happened in memory
  // before this is called, so a failure marks the DB dirty rather than undoing it.
  function persistNow(): void {
    dirty = true
    try {
      persist()
    } catch (err) {
      throw new PersistFailedError(err)
    }
    dirty = false
  }

  function persistAfterWrite(): void {
    try {
      persistNow()
    } catch (err) {
      onPersistFailed(err)
    }
  }

  function persistUnlessInTransaction(): void {
    if (depth === 0) persistAfterWrite()
  }

  function transaction<T>(fn: () => T): T {
    if (fn.constructor?.name === 'AsyncFunction') throw new Error(ASYNC_TRANSACTION_MESSAGE)
    if (depth > 0) {
      // Join the outer transaction: its COMMIT/ROLLBACK covers these writes too.
      depth++
      try {
        const result = fn()
        if (isThenable(result)) {
          void Promise.resolve(result).catch(() => {})
          throw new Error(ASYNC_TRANSACTION_MESSAGE)
        }
        return result
      } finally {
        depth--
      }
    }

    sqlDb.run('BEGIN')
    depth = 1
    let result: T
    try {
      result = fn()
      if (isThenable(result)) {
        void Promise.resolve(result).catch(() => {})
        throw new Error(ASYNC_TRANSACTION_MESSAGE)
      }
      depth = 0
      sqlDb.run('COMMIT')
    } catch (err) {
      depth = 0
      try {
        sqlDb.run('ROLLBACK')
      } catch {
        // No transaction left open (e.g. COMMIT itself already ended it).
      }
      throw err
    }
    // sql.js refuses export() while a transaction is open, so persist only now.
    // If this fails, the on-disk file stays the last good version and the DB is dirty.
    persistAfterWrite()
    return result
  }

  return {
    exec(sql: string): void {
      sqlDb.run(sql)
      persistUnlessInTransaction()
    },
    prepare(sql: string): Stmt {
      return {
        run(...args: unknown[]) {
          sqlDb.run(sql, args as never)
          const idRows = rowsFromExec(sqlDb.exec('SELECT last_insert_rowid() AS id'))
          const lastInsertRowid = Number(idRows[0]?.id ?? 0)
          persistUnlessInTransaction()
          return { lastInsertRowid }
        },
        get(...args: unknown[]) {
          const stmt = sqlDb.prepare(sql)
          try {
            stmt.bind(args as never)
            return stmt.step() ? stmt.getAsObject() : undefined
          } finally {
            stmt.free()
          }
        },
        all(...args: unknown[]) {
          const stmt = sqlDb.prepare(sql)
          try {
            stmt.bind(args as never)
            const rows: Record<string, unknown>[] = []
            while (stmt.step()) rows.push(stmt.getAsObject())
            return rows
          } finally {
            stmt.free()
          }
        }
      }
    },
    transaction,
    isDirty: () => dirty,
    flush(): void {
      if (dirty && depth === 0) persistNow()
    }
  }
}
