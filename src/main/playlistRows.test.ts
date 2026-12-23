import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import type { PlaylistItemNode, Recording } from '@shared/types'
import { hiddenWork } from './missingFiles'
import {
  assertSnapshotItems,
  childrenByParent,
  insertRecordingAfterRows,
  moveItemRow,
  playlistItemRows,
  playlistSummaryRows,
  relinkFolderRows,
  restoreItemRows,
  writeFolderLevel
} from './playlistRows'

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

describe('hidden recordings (missing files, M11-M13)', () => {
  const HIDDEN = new Set([2, 3])
  const NONE = new Set<number>()
  /** 1, 2 (hidden), 3 (hidden), a group holding 2 and 4, then 5; each recording lasts 10 s. */
  function playlist(): Db {
    const db = library()
    db.prepare('UPDATE recordings SET duration = 10').run()
    item(db, { id: 1, position: 0, kind: 'recording', recordingId: 1 })
    item(db, { id: 2, position: 1, kind: 'recording', recordingId: 2 })
    item(db, { id: 3, position: 2, kind: 'recording', recordingId: 3 })
    item(db, { id: 4, position: 3, kind: 'group' })
    item(db, { id: 5, parent: 4, position: 0, kind: 'recording', recordingId: 2 })
    item(db, { id: 6, parent: 4, position: 1, kind: 'recording', recordingId: 4 })
    item(db, { id: 7, position: 4, kind: 'recording', recordingId: 5 })
    return db
  }
  const order = (db: Db): number[] => (db.prepare('SELECT id FROM playlist_items WHERE parent_group_id IS NULL ORDER BY position').all() as { id: number }[]).map((r) => r.id)
  const ids = (rowsOf: { id: number }[]): number[] => rowsOf.map((r) => r.id).sort((a, b) => a - b)

  it('M11: counts, durations and rows leave them out; M13: they show again once nothing hides them', () => {
    const db = playlist()
    db.prepare("INSERT INTO playlists (id, name, created_at) VALUES (2, 'Only hidden', '2026-01-02')").run()
    db.prepare("INSERT INTO playlist_items (id, playlist_id, position, kind, recording_id) VALUES (20, 2, 0, 'recording', 2)").run()
    expect(playlistSummaryRows(db, HIDDEN).map((p) => [p.id, p.item_count, p.total_duration])).toEqual([[1, 3, 30], [2, 0, 0]])
    expect(playlistSummaryRows(db, NONE).map((p) => [p.id, p.item_count, p.total_duration])).toEqual([[1, 6, 60], [2, 1, 10]])
    const shown = (hidden: Set<number>, includeHidden?: boolean): number[] => ids(playlistItemRows<{ id: number; recording_id: number | null }>(db, 1, hidden, includeHidden))
    expect(shown(HIDDEN)).toEqual([1, 4, 6, 7])
    expect(shown(NONE)).toEqual([1, 2, 3, 4, 5, 6, 7])
    // M12: the snapshot an Undo restores has them all.
    expect(shown(HIDDEN, true)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('M12: one move goes past the next visible item, and hidden rows keep their places', () => {
    const db = playlist()
    moveItemRow(db, 1, 'down', HIDDEN)
    expect(order(db)).toEqual([4, 2, 3, 1, 7])
    moveItemRow(db, 1, 'up', HIDDEN)
    expect(order(db)).toEqual([1, 2, 3, 4, 7])
  })

  it('M12: the first and last visible items stay put, also with hidden rows beyond them', () => {
    const db = playlist()
    moveItemRow(db, 6, 'up', HIDDEN)
    expect(rows(db, 4).map((r) => r.recording_id)).toEqual([2, 4])
    moveItemRow(db, 7, 'down', HIDDEN)
    moveItemRow(db, 99, 'up', HIDDEN)
    expect(order(db)).toEqual([1, 2, 3, 4, 7])
  })

  it('swaps with the direct neighbour when nothing is hidden', () => {
    const db = playlist()
    moveItemRow(db, 1, 'down', NONE)
    expect(order(db)).toEqual([2, 1, 3, 4, 7])
  })
})

describe('restoreItemRows (Undo, M12)', () => {
  interface Row {
    id: number
    parent_group_id: number | null
    position: number
    kind: PlaylistItemNode['kind']
    recording_id: number | null
    name: string | null
    folder_path: string | null
    linked_at: string | null
    added_at: string | null
  }

  /** What `getPlaylistTree` hands out with `includeHidden`. */
  function snapshot(db: Db, open: ReadonlySet<number> = new Set()): PlaylistItemNode[] {
    const byParent = childrenByParent(playlistItemRows<Row>(db, 1, hiddenWork(db, open).recordingIds, true))
    const build = (parent: number | null): PlaylistItemNode[] =>
      (byParent.get(parent) ?? []).map((r) => ({
        id: r.id,
        kind: r.kind,
        position: r.position,
        recording: r.recording_id === null ? null : ({ id: r.recording_id, fileName: `${r.recording_id}.mp4` } as Recording),
        name: r.name,
        folderPath: r.folder_path,
        linkedAt: r.linked_at,
        missing: false,
        children: build(r.id),
        addedAt: r.added_at
      }))
    return build(null)
  }

  /** The rows as nested values without ids, which a restore renews. */
  function shape(db: Db, parent: number | null = null): unknown[] {
    const list = db.prepare('SELECT * FROM playlist_items WHERE playlist_id = 1 AND parent_group_id IS ? ORDER BY position').all(parent) as Row[]
    return list.map((r) => [r.position, r.kind, r.recording_id, r.name, r.folder_path, r.linked_at, r.added_at, shape(db, r.id)])
  }

  /** 1, 2 (missing), 3, then a linked folder with 4, a sub-folder (5 missing, 6 NEW) and 7 (missing). */
  function playlist(): Db {
    const db = library()
    db.prepare("UPDATE recordings SET missing = 'kept' WHERE id IN (2, 5, 7)").run()
    item(db, { id: 1, position: 0, kind: 'recording', recordingId: 1 })
    item(db, { id: 2, position: 1, kind: 'recording', recordingId: 2 })
    item(db, { id: 3, position: 2, kind: 'recording', recordingId: 3 })
    item(db, { id: 4, position: 3, kind: 'linked_folder', folder: 'Z:/gone' })
    item(db, { id: 5, parent: 4, position: 0, kind: 'recording', recordingId: 4 })
    item(db, { id: 6, parent: 4, position: 2, kind: 'linked_folder', folder: 'Z:/gone/sub' })
    item(db, { id: 7, parent: 6, position: 0, kind: 'recording', recordingId: 5 })
    item(db, { id: 8, parent: 6, position: 1, kind: 'recording', recordingId: 6 })
    item(db, { id: 9, parent: 4, position: 5, kind: 'recording', recordingId: 7 })
    db.prepare("UPDATE playlist_items SET name = 'Named', linked_at = '2026-03-03' WHERE kind = 'linked_folder'").run()
    db.prepare("UPDATE playlist_items SET added_at = '2026-04-04' WHERE id = 8").run()
    return db
  }
  const clear = (db: Db): void => void db.prepare('DELETE FROM playlist_items WHERE playlist_id = 1').run()

  it('puts a deleted playlist back exactly: a hidden row between shown ones, and a folder gone from disk with its sub-folder', () => {
    const db = playlist()
    const before = shape(db)
    const items = snapshot(db)
    clear(db)
    expect(shape(db)).toEqual([])
    expect(restoreItemRows(db, 1, null, items)).toEqual([])
    expect(shape(db)).toEqual(before)
  })

  it('puts back a missing recording that was open when the snapshot was taken', () => {
    const db = playlist()
    const before = shape(db)
    const items = snapshot(db, new Set([5]))
    clear(db)
    expect(restoreItemRows(db, 1, null, items)).toEqual([])
    expect(shape(db)).toEqual(before)
  })

  it('leaves out and names a recording deleted meanwhile; the others keep their places', () => {
    const db = playlist()
    const items = snapshot(db)
    clear(db)
    db.prepare('DELETE FROM recordings WHERE id IN (2, 5)').run()
    expect(restoreItemRows(db, 1, null, items)).toEqual(['2.mp4: no longer in the library', '5.mp4: no longer in the library'])
    const top = rows(db, null)
    expect(top.map((r) => r.recording_id)).toEqual([1, 3, null])
    const folder = db.prepare("SELECT id FROM playlist_items WHERE folder_path = 'Z:/gone'").get() as { id: number }
    expect(rows(db, folder.id).map((r) => [r.recording_id, r.position])).toEqual([[4, 0], [null, 2], [7, 5]])
  })

  it('puts one removed item at the end of its group, after hidden rows too', () => {
    const db = library()
    item(db, { id: 1, position: 0, kind: 'group' })
    item(db, { id: 2, parent: 1, position: 0, kind: 'recording', recordingId: 1 })
    item(db, { id: 3, parent: 1, position: 1, kind: 'recording', recordingId: 2 })
    item(db, { id: 4, parent: 1, position: 2, kind: 'recording', recordingId: 3 })
    const [first] = snapshot(db)[0].children
    db.prepare('DELETE FROM playlist_items WHERE id = 2').run()
    expect(restoreItemRows(db, 1, 1, [first])).toEqual([])
    expect(rows(db, 1).map((r) => r.recording_id)).toEqual([2, 3, 1])
  })

  it('writes nothing when the playlist or the group is gone, or when a write fails', () => {
    const db = playlist()
    const items = snapshot(db)
    clear(db)
    expect(() => restoreItemRows(db, 9, null, items)).toThrow(/no longer exists/)
    expect(() => restoreItemRows(db, 1, 4, items)).toThrow(/no longer in the playlist/)
    expect(() => restoreItemRows(db, 1, null, [...items, { ...items[3], position: 9, kind: 'other' as 'group' }])).toThrow()
    expect(shape(db)).toEqual([])
  })

  it('accepts a snapshot and refuses anything else', () => {
    const items = snapshot(playlist())
    expect(() => assertSnapshotItems(items)).not.toThrow()
    const bad: unknown[] = [
      null,
      {},
      [null],
      [{ ...items[0], kind: 'other' }],
      [{ ...items[0], position: '1' }],
      [{ ...items[0], recording: { id: 'x', fileName: 'a' } }],
      [{ ...items[3], folderPath: 5 }],
      [{ ...items[3], children: [{}] }]
    ]
    for (const value of bad) expect(() => assertSnapshotItems(value)).toThrow('Invalid playlist items.')
  })
})
