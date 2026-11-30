import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ImportedPackageStatus } from '@shared/types'
import { wrap, type Db } from './dbWrap'
import {
  findGroup,
  findPlaylistRecording,
  insertFileMarkIfNew,
  insertNoteIfNew,
  insertPatientMarkIfNew,
  parseImportedPackages,
  upsertImportedPackage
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
