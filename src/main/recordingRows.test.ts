import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { recordingRowByPath, UPSERT_SCANNED_RECORDING } from './recordingRows'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

function library(): Db {
  const raw = new SQL.Database()
  createTables(raw)
  const db = wrap(raw, () => {})
  migrate(raw, db)
  return db
}

const all = (db: Db): unknown[] => db.prepare('SELECT file_path, fps, frame_count, duration, codec, thumb_path FROM recordings').all()
const scanned = (db: Db, path: string, probed: [number, number, number, string, string] | [null, null, null, null, null]): void => {
  db.prepare(UPSERT_SCANNED_RECORDING).run(null, path, 'a.mp4', 'video', null, ...probed)
}

describe('rescanning a known file', () => {
  it('keeps what is stored when the rescan did not probe it, and takes new values when it did', () => {
    const db = library()
    scanned(db, 'C:/v/a.mp4', [25, 50, 2, 'h264', 'C:/t/1.jpg'])
    scanned(db, 'C:/v/a.mp4', [null, null, null, null, null])
    expect(all(db)).toEqual([{ file_path: 'C:/v/a.mp4', fps: 25, frame_count: 50, duration: 2, codec: 'h264', thumb_path: 'C:/t/1.jpg' }])
    scanned(db, 'C:/v/a.mp4', [30, 90, 3, 'vp9', 'C:/t/2.jpg'])
    expect(all(db)).toEqual([{ file_path: 'C:/v/a.mp4', fps: 30, frame_count: 90, duration: 3, codec: 'vp9', thumb_path: 'C:/t/2.jpg' }])
  })

  it('adds no second row for a path that differs only in case (CR-50)', () => {
    const db = library()
    scanned(db, 'C:/v/a.mp4', [25, 50, 2, 'h264', 'C:/t/1.jpg'])
    const found = recordingRowByPath(db, 'C:/V/A.MP4', 'win32') as { file_path: string }
    scanned(db, found.file_path, [null, null, null, null, null])
    expect(all(db)).toHaveLength(1)
    expect(recordingRowByPath(db, 'C:/V/A.MP4', 'linux')).toBeUndefined()
  })
})
