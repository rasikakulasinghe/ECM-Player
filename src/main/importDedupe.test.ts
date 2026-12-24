import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ImportedPackageStatus } from '@shared/types'
import { wrap, type Db } from './dbWrap'
import {
  findGroup,
  findPreviousImport,
  findPlaylistRecording,
  hasAnnotation,
  insertFileMarkIfNew,
  insertNoteIfNew,
  insertPatientMarkIfNew,
  localPictureToKeep,
  mergeExportedItems,
  parseImportedPackages,
  pickReusableCopy,
  type ImportedRecordingFields,
  type MergeDeps,
  type MergeItem,
  upsertImportedPackage,
  upsertImportedRecording
} from './importDedupe'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

let db: Db
const T = '2026-11-30T00:00:00.000Z'

function count(table: string): number {
  return Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n)
}

beforeEach(() => {
  const raw = new SQL.Database()
  raw.run(`
    CREATE TABLE video_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, recording_id INTEGER NOT NULL, frame INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE TABLE marks (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ref_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE TABLE playlist_items (id INTEGER PRIMARY KEY AUTOINCREMENT, playlist_id INTEGER NOT NULL, parent_group_id INTEGER, position INTEGER NOT NULL, kind TEXT NOT NULL, recording_id INTEGER, name TEXT);
    CREATE TABLE annotations (id INTEGER PRIMARY KEY AUTOINCREMENT, recording_id INTEGER NOT NULL UNIQUE, base_path TEXT NOT NULL);
  `)
  db = wrap(raw, () => {})
})

describe('insertNoteIfNew', () => {
  it('adds the same note only once', () => {
    expect(insertNoteIfNew(db, 1, 10, 'a', T)).toBe(true)
    expect(insertNoteIfNew(db, 1, 10, 'a', T)).toBe(false)
    expect(count('video_notes')).toBe(1)
  })

  it('adds a note with a different frame, text or recording', () => {
    insertNoteIfNew(db, 1, 10, 'a', T)
    expect(insertNoteIfNew(db, 1, 11, 'a', T)).toBe(true)
    expect(insertNoteIfNew(db, 1, 10, 'b', T)).toBe(true)
    expect(insertNoteIfNew(db, 2, 10, 'a', T)).toBe(true)
    expect(count('video_notes')).toBe(4)
  })
})

describe('marks', () => {
  it('adds the same file bookmark only once', () => {
    expect(insertFileMarkIfNew(db, 5, 'x', T)).toBe(true)
    expect(insertFileMarkIfNew(db, 5, 'x', T)).toBe(false)
    expect(count('marks')).toBe(1)
    expect(insertFileMarkIfNew(db, 5, 'y', T)).toBe(true)
    expect(insertFileMarkIfNew(db, 6, 'x', T)).toBe(true)
    expect(count('marks')).toBe(3)
  })

  it('adds the same patient bookmark only once', () => {
    expect(insertPatientMarkIfNew(db, 'P1', 'x', T)).toBe(true)
    expect(insertPatientMarkIfNew(db, 'P1', 'x', T)).toBe(false)
    expect(count('marks')).toBe(1)
  })

  it('keeps file and patient bookmarks with the same ref and note apart', () => {
    insertPatientMarkIfNew(db, '5', 'x', T)
    expect(insertFileMarkIfNew(db, 5, 'x', T)).toBe(true)
    expect(count('marks')).toBe(2)
  })
})

describe('playlist lookups', () => {
  function addItem(playlistId: number, parent: number | null, kind: string, recordingId: number | null, name: string | null): number {
    return db
      .prepare('INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id, name) VALUES (?, ?, 0, ?, ?, ?)')
      .run(playlistId, parent, kind, recordingId, name).lastInsertRowid
  }

  it('finds a recording at the top level and inside a group', () => {
    const top = addItem(1, null, 'recording', 7, null)
    const g = addItem(1, null, 'group', null, 'G')
    const inner = addItem(1, g, 'recording', 8, null)
    expect(findPlaylistRecording(db, 1, null, 7)).toBe(top)
    expect(findPlaylistRecording(db, 1, g, 8)).toBe(inner)
    expect(findPlaylistRecording(db, 1, null, 8)).toBeNull()
    expect(findPlaylistRecording(db, 1, g, 7)).toBeNull()
    expect(findPlaylistRecording(db, 2, null, 7)).toBeNull()
  })

  it('finds a group by name under the same parent only', () => {
    const g = addItem(1, null, 'group', null, 'G')
    const sub = addItem(1, g, 'group', null, 'Sub')
    expect(findGroup(db, 1, null, 'G')).toBe(g)
    expect(findGroup(db, 1, g, 'Sub')).toBe(sub)
    expect(findGroup(db, 1, null, 'Sub')).toBeNull()
    expect(findGroup(db, 1, null, 'g')).toBeNull()
    expect(findGroup(db, 2, null, 'G')).toBeNull()
  })
})

describe('mergeExportedItems', () => {
  const recordingIds: Record<string, number> = { 'a.mp4': 1, 'b.mp4': 2, 'c.mp4': 3 }

  function deps(merge: boolean): MergeDeps {
    const nextPos = (playlistId: number, parent: number | null): number =>
      Number((db.prepare('SELECT count(*) AS n FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ?').get(playlistId, parent) as { n: number }).n)
    return {
      recordingIdFor: (mediaPath) => recordingIds[mediaPath],
      addRecording: (playlistId, recordingId, parent) => {
        db.prepare("INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id) VALUES (?, ?, ?, 'recording', ?)").run(
          playlistId,
          parent,
          nextPos(playlistId, parent),
          recordingId
        )
      },
      addGroup: (playlistId, parent, name) =>
        db
          .prepare("INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name) VALUES (?, ?, ?, 'group', ?)")
          .run(playlistId, parent, nextPos(playlistId, parent), name).lastInsertRowid,
      merge
    }
  }

  const nested: MergeItem[] = [
    { kind: 'recording', mediaPath: 'a.mp4' },
    {
      kind: 'group',
      name: 'Outer',
      children: [{ kind: 'recording', mediaPath: 'b.mp4' }, { kind: 'group', name: 'Inner', children: [{ kind: 'recording', mediaPath: 'c.mp4' }] }]
    },
    { kind: 'linked_folder', name: 'Linked', children: [{ kind: 'recording', mediaPath: 'a.mp4' }] },
    { kind: 'recording', mediaPath: 'missing.mp4' }
  ]

  const twoGroups: MergeItem[] = [
    { kind: 'group', name: null, children: [{ kind: 'recording', mediaPath: 'a.mp4' }] },
    { kind: 'group', name: 'Group', children: [{ kind: 'recording', mediaPath: 'a.mp4' }] }
  ]

  it('creates the nested tree, then merging it again adds nothing', () => {
    mergeExportedItems(db, 1, nested, deps(false))
    expect(count('playlist_items')).toBe(7)
    mergeExportedItems(db, 1, nested, deps(true))
    expect(count('playlist_items')).toBe(7)
  })

  it('merging fills in only what is missing from an existing group', () => {
    deps(false).addGroup(1, null, 'Outer')
    mergeExportedItems(db, 1, nested, deps(true))
    expect(count('playlist_items')).toBe(7)
    expect(Number((db.prepare("SELECT count(*) AS n FROM playlist_items WHERE kind = 'group' AND name = 'Outer'").get() as { n: number }).n)).toBe(1)
  })

  it('keeps two sibling groups named "Group" on a fresh playlist', () => {
    mergeExportedItems(db, 1, twoGroups, deps(false))
    expect(count('playlist_items')).toBe(4)
  })

  it('keeps two sibling groups named "Group" on the first merge into an empty playlist', () => {
    mergeExportedItems(db, 1, twoGroups, deps(true))
    expect(count('playlist_items')).toBe(4)
    mergeExportedItems(db, 1, twoGroups, deps(true))
    expect(count('playlist_items')).toBe(4)
  })

  it('keeps the same recording twice under one parent on a fresh playlist and a first merge', () => {
    const twice: MergeItem[] = [
      { kind: 'recording', mediaPath: 'a.mp4' },
      { kind: 'recording', mediaPath: 'a.mp4' }
    ]
    mergeExportedItems(db, 1, twice, deps(false))
    expect(count('playlist_items')).toBe(2)
    mergeExportedItems(db, 2, twice, deps(true))
    expect(count('playlist_items')).toBe(4)
  })

  it('re-merging two same-name sibling groups pairs them one to one', () => {
    const groupsXY: MergeItem[] = [
      { kind: 'group', name: 'Group', children: [{ kind: 'recording', mediaPath: 'a.mp4' }] },
      { kind: 'group', name: 'Group', children: [{ kind: 'recording', mediaPath: 'b.mp4' }] }
    ]
    mergeExportedItems(db, 1, groupsXY, deps(false))
    expect(count('playlist_items')).toBe(4)
    mergeExportedItems(db, 1, groupsXY, deps(true))
    expect(count('playlist_items')).toBe(4)
    const groups = db.prepare("SELECT id FROM playlist_items WHERE kind = 'group' ORDER BY position").all() as { id: number }[]
    const parentOf = (recordingId: number): number =>
      Number((db.prepare('SELECT parent_group_id AS p FROM playlist_items WHERE recording_id = ?').get(recordingId) as { p: number }).p)
    expect(parentOf(1)).toBe(Number(groups[0].id))
    expect(parentOf(2)).toBe(Number(groups[1].id))
  })

  it('an export listing a recording twice adds one row to a playlist holding it once', () => {
    deps(false).addRecording(1, 1, null)
    const twice: MergeItem[] = [
      { kind: 'recording', mediaPath: 'a.mp4' },
      { kind: 'recording', mediaPath: 'a.mp4' }
    ]
    mergeExportedItems(db, 1, twice, deps(true))
    expect(count('playlist_items')).toBe(2)
  })

  it('does not dedupe against another playlist', () => {
    mergeExportedItems(db, 1, nested, deps(false))
    mergeExportedItems(db, 2, nested, deps(true))
    expect(count('playlist_items')).toBe(14)
  })
})

describe('hasAnnotation', () => {
  it('is true only for a recording that already has a drawing', () => {
    db.prepare('INSERT INTO annotations (recording_id, base_path) VALUES (?, ?)').run(4, '/b.png')
    expect(hasAnnotation(db, 4)).toBe(true)
    expect(hasAnnotation(db, 5)).toBe(false)
  })
})

describe('imported packages list', () => {
  const entry = (id: string, name: string): ImportedPackageStatus => ({ id, name, folderPath: `/p/${name}`, importedAt: T, missing: false })

  it('replaces an entry with the same id instead of appending', () => {
    const list = [entry('a', 'old'), entry('b', 'b')]
    const next = upsertImportedPackage(list, { ...entry('a', 'new'), missing: false })
    expect(next).toHaveLength(2)
    expect(next[0].name).toBe('new')
    expect(list[0].name).toBe('old')
  })

  it('appends a new id and collapses older duplicates', () => {
    expect(upsertImportedPackage([entry('a', 'a')], entry('c', 'c'))).toHaveLength(2)
    expect(upsertImportedPackage([entry('a', '1'), entry('a', '2')], entry('a', '3'))).toEqual([entry('a', '3')])
  })

  it('parses garbage as an empty list', () => {
    expect(parseImportedPackages(null)).toEqual([])
    expect(parseImportedPackages('')).toEqual([])
    expect(parseImportedPackages('{not json')).toEqual([])
    expect(parseImportedPackages('{"id":"a"}')).toEqual([])
    expect(parseImportedPackages('[1, null, {"id":"a","name":"n"}]')).toEqual([{ id: 'a', name: 'n' }])
  })
})

describe('pickReusableCopy', () => {
  const sha: Record<string, string> = { 'D:/data/_Imported/old/_media/Pl/P1/video/1_a.mp4': 'abc', 'D:/data/_Imported/old2/_media/Pl/P1/video/1_a.mp4': 'zzz' }
  const hash = async (p: string): Promise<string> => {
    if (!(p in sha)) throw new Error('gone')
    return sha[p]
  }
  const all = Object.keys(sha)
  it('reuses an earlier import whose checksum matches', async () => {
    expect(await pickReusableCopy(all, 'media/Pl/P1/video/1_a.mp4', 'abc', hash, () => true)).toBe(all[0])
  })
  it('skips a copy with a different checksum, a missing file and a different path', async () => {
    expect(await pickReusableCopy(all, 'media/Pl/P1/video/1_a.mp4', 'nope', hash, () => true)).toBeNull()
    expect(await pickReusableCopy(all, 'media/Pl/P1/video/1_a.mp4', 'abc', hash, () => false)).toBeNull()
    expect(await pickReusableCopy(all, 'media/Pl/P2/video/1_a.mp4', 'abc', hash, () => true)).toBeNull()
  })
  it('does nothing without a recorded checksum', async () => {
    expect(await pickReusableCopy(all, 'media/Pl/P1/video/1_a.mp4', undefined, hash, () => true)).toBeNull()
    expect(await pickReusableCopy(all, 'media/Pl/P1/video/1_a.mp4', '', hash, () => true)).toBeNull()
  })
})

describe('findPreviousImport', () => {
  it('finds an earlier import by export id only', () => {
    const list: ImportedPackageStatus[] = [{ id: 'a', name: 'A' } as ImportedPackageStatus, { id: 'b', name: 'B', importedAt: 'T' } as ImportedPackageStatus]
    expect(findPreviousImport(list, 'b')?.importedAt).toBe('T')
    expect(findPreviousImport(list, 'c')).toBeUndefined()
  })
})

describe('upsertImportedRecording', () => {
  const fields = (over: Partial<ImportedRecordingFields> = {}): ImportedRecordingFields => ({
    destPath: 'C:/x/a.mp4',
    fileName: 'a.mp4',
    kind: 'video',
    fps: 25,
    frameCount: 100,
    duration: 4,
    codec: 'h264',
    thumbPath: null,
    ...over
  })
  beforeEach(() => {
    db.exec('CREATE TABLE recordings (id INTEGER PRIMARY KEY AUTOINCREMENT, assessment_id INTEGER, file_path TEXT NOT NULL UNIQUE, file_name TEXT NOT NULL, kind TEXT NOT NULL, captured_at TEXT, fps REAL, frame_count INTEGER, duration REAL, codec TEXT, thumb_path TEXT, missing TEXT)')
  })
  it('a new file is added; the same file again is not counted as added', () => {
    expect(upsertImportedRecording(db, 1, fields()).added).toBe(true)
    expect(upsertImportedRecording(db, 1, fields()).added).toBe(false)
    expect(count('recordings')).toBe(1)
  })
  it('a plain re-import moves the row to the visit of this import', () => {
    upsertImportedRecording(db, 1, fields())
    upsertImportedRecording(db, 2, fields())
    expect((db.prepare('SELECT assessment_id AS a FROM recordings').get() as { a: number }).a).toBe(2)
  })
  it('a reused earlier copy keeps its visit and is never counted as added', () => {
    const first = upsertImportedRecording(db, 1, fields())
    const again = upsertImportedRecording(db, 2, fields({ reusedEarlierCopy: true }))
    expect(again).toEqual({ id: first.id, added: false })
    expect((db.prepare('SELECT assessment_id AS a FROM recordings').get() as { a: number }).a).toBe(1)
  })
})

describe('localPictureToKeep (N1)', () => {
  const dest = 'D:\\lib\\_Imported\\x\\_media\\Pl\\Ann\\image\\3_a.png'
  beforeEach(() => {
    db.exec('DROP TABLE IF EXISTS recordings; DROP TABLE IF EXISTS annotations;')
    db.exec('CREATE TABLE recordings (id INTEGER PRIMARY KEY AUTOINCREMENT, file_path TEXT NOT NULL UNIQUE);')
    db.exec('CREATE TABLE annotations (recording_id INTEGER NOT NULL UNIQUE);')
    db.prepare('INSERT INTO recordings (file_path) VALUES (?)').run(dest)
  })

  it('keeps the local file, under its stored path, once its row has a drawing', () => {
    expect(localPictureToKeep(db, dest, () => true, 'win32')).toBeNull()
    db.prepare('INSERT INTO annotations (recording_id) VALUES (1)').run()
    expect(localPictureToKeep(db, dest, () => true, 'win32')).toBe(dest)
    expect(localPictureToKeep(db, dest.toLowerCase(), () => true, 'win32')).toBe(dest)
  })

  it('a deleted local file, or one not in the library, is copied from the package again', () => {
    db.prepare('INSERT INTO annotations (recording_id) VALUES (1)').run()
    expect(localPictureToKeep(db, dest, () => false, 'win32')).toBeNull()
    expect(localPictureToKeep(db, 'D:\\other.png', () => true, 'win32')).toBeNull()
  })
})
