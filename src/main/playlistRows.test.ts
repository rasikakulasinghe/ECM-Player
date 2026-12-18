import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { childrenByParent, insertRecordingAfterRows, relinkFolderRows, writeFolderLevel } from './playlistRows'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

function library(): Db {
  const raw = new SQL.Database()
  createTables(raw)
  const db = wrap(raw, () => {})
  migrate(raw, db)
  db.prepare("INSERT INTO playlists (id, name, created_at) VALUES (1, 'P', '2026-01-01')").run()
  for (let id = 1; id <= 9; id++) {
    db.prepare("INSERT INTO recordings (id, file_path, file_name, kind) VALUES (?, ?, ?, 'video')").run(id, `C:/v/${id}.mp4`, `${id}.mp4`)
  }
  return db
}

const item = (db: Db, row: { id: number; parent?: number | null; position: number; kind: string; recordingId?: number; folder?: string }): void => {
  db.prepare('INSERT INTO playlist_items (id, playlist_id, parent_group_id, position, kind, recording_id, folder_path) VALUES (?, 1, ?, ?, ?, ?, ?)').run(
    row.id,
    row.parent ?? null,
    row.position,
    row.kind,
    row.recordingId ?? null,
    row.folder ?? null
  )
}

const rows = (db: Db, parent: number | null): { kind: string; recording_id: number | null; position: number }[] =>
  (parent === null
    ? db.prepare('SELECT kind, recording_id, position FROM playlist_items WHERE parent_group_id IS NULL ORDER BY position').all()
    : db.prepare('SELECT kind, recording_id, position FROM playlist_items WHERE parent_group_id = ? ORDER BY position').all(parent)) as {
    kind: string
    recording_id: number | null
    position: number
  }[]

describe('insertRecordingAfterRows (T1, F2)', () => {
  it('inserts right after the video and shifts later siblings', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'recording', recordingId: 1 })
    item(db, { id: 2, position: 1, kind: 'recording', recordingId: 2 })
    insertRecordingAfterRows(db, 1, 1, 9)
    expect(rows(db, null).map((r) => r.recording_id)).toEqual([1, 9, 2])
  })

  it('goes after the outermost linked folder when the video sits in a nested linked subfolder', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'linked_folder', folder: 'C:/a' })
    item(db, { id: 2, parent: 1, position: 0, kind: 'linked_folder', folder: 'C:/a/b' })
    item(db, { id: 3, parent: 2, position: 0, kind: 'recording', recordingId: 1 })
    item(db, { id: 4, position: 1, kind: 'recording', recordingId: 2 })
    insertRecordingAfterRows(db, 1, 1, 9)
    expect(rows(db, null).map((r) => r.recording_id)).toEqual([null, 9, 2])
    expect(rows(db, 2).map((r) => r.recording_id)).toEqual([1])
  })

  it('stays inside a plain group', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'group' })
    item(db, { id: 2, parent: 1, position: 0, kind: 'recording', recordingId: 1 })
    insertRecordingAfterRows(db, 1, 1, 9)
    expect(rows(db, 1).map((r) => r.recording_id)).toEqual([1, 9])
  })

  it('appends at the top level when the video is not in the playlist', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'recording', recordingId: 1 })
    insertRecordingAfterRows(db, 1, 5, 9)
    expect(rows(db, null).map((r) => r.recording_id)).toEqual([1, 9])
  })
})

describe('relinkFolderRows (T2, D5)', () => {
  it('rewrites the folder and its own linked descendants, never a sibling link under the old path', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'linked_folder', folder: 'C:/old' })
    item(db, { id: 2, parent: 1, position: 0, kind: 'linked_folder', folder: 'C:/old/sub' })
    item(db, { id: 3, parent: 2, position: 0, kind: 'linked_folder', folder: 'C:/old/sub/deeper' })
    item(db, { id: 4, position: 1, kind: 'linked_folder', folder: 'C:/old/sibling' })
    relinkFolderRows(db, 1, 'D:/new')
    const paths = db.prepare('SELECT id, folder_path FROM playlist_items ORDER BY id').all()
    expect(paths).toEqual([
      { id: 1, folder_path: 'D:/new' },
      { id: 2, folder_path: 'D:/new/sub' },
      { id: 3, folder_path: 'D:/new/sub/deeper' },
      { id: 4, folder_path: 'C:/old/sibling' }
    ])
  })

  it('refuses an item that is not a linked folder', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'group' })
    expect(() => relinkFolderRows(db, 1, 'D:/x')).toThrow(/not a linked folder/)
  })
})

describe('writeFolderLevel (T2)', () => {
  const planned = [
    { type: 'dir' as const, name: 'sub', fullPath: 'C:/f/sub' },
    { type: 'file' as const, name: '1.mp4', fullPath: 'C:/v/1.mp4' },
    { type: 'file' as const, name: '2.mp4', fullPath: 'C:/v/2.mp4' }
  ]
  const recordingFor = (e: { fullPath: string }): { id: number } => ({ id: Number(e.fullPath.match(/(\d+)\.mp4$/)![1]) })

  it('adds nothing twice on a rescan, and marks NEW only on a rescan', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'linked_folder', folder: 'C:/f' })
    const first = writeFolderLevel(db, { playlistId: 1, parentItemId: 1, planned, addedAt: null, keyOf: (p) => p.toLowerCase(), recordingFor })
    expect(first.added).toBe(3)
    expect(first.subfolders).toHaveLength(1)
    const again = writeFolderLevel(db, {
      playlistId: 1,
      parentItemId: 1,
      planned: [...planned, { type: 'file', name: '3.mp4', fullPath: 'C:/v/3.mp4' }, { type: 'dir', name: 'SUB', fullPath: 'C:/F/SUB' }],
      addedAt: '2026-02-02',
      keyOf: (p) => p.toLowerCase(),
      recordingFor
    })
    expect(again.added).toBe(1)
    expect(again.subfolders.map((s) => s.id)).toEqual([first.subfolders[0].id, first.subfolders[0].id])
    const added = db.prepare('SELECT recording_id, added_at FROM playlist_items WHERE parent_group_id = 1 AND kind = ? ORDER BY position').all('recording')
    expect(added).toEqual([
      { recording_id: 1, added_at: null },
      { recording_id: 2, added_at: null },
      { recording_id: 3, added_at: '2026-02-02' }
    ])
  })

  it('reports a file whose recording went missing', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'linked_folder', folder: 'C:/f' })
    const res = writeFolderLevel(db, { playlistId: 1, parentItemId: 1, planned: [planned[1]], addedAt: null, keyOf: (p) => p, recordingFor: () => null })
    expect(res.added).toBe(0)
    expect(res.skipped[0]).toMatch(/went missing/)
  })
})

describe('childrenByParent (F13)', () => {
  it('groups once and sorts each group by position', () => {
    const grouped = childrenByParent([
      { id: 1, parent_group_id: null, position: 1 },
      { id: 2, parent_group_id: null, position: 0 },
      { id: 3, parent_group_id: 2, position: 0 }
    ])
    expect(grouped.get(null)!.map((r) => r.id)).toEqual([2, 1])
    expect(grouped.get(2)!.map((r) => r.id)).toEqual([3])
  })
})
