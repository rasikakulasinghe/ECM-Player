import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { playlistQuestions, writeImportedPlaylists } from './importPlaylists'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})
let db: Db
beforeEach(() => {
  const raw = new SQL.Database()
  createTables(raw)
  db = wrap(raw, () => {})
  migrate(raw, db)
})

const add = (name: string): number => Number(db.prepare("INSERT INTO playlists (name, created_at) VALUES (?, 't')").run(name).lastInsertRowid)
const names = (): unknown[] => (db.prepare('SELECT name FROM playlists ORDER BY id').all() as { name: string }[]).map((r) => r.name)
/** Imports one playlist per name; each holds one group named by its place. */
function run(list: string[], choices: Record<string, 'merge' | 'keep-separate'> = {}, previous: (number | null)[] = []): ReturnType<typeof writeImportedPlaylists> {
  return writeImportedPlaylists(db, list, list.map((_n, i) => ({ items: [{ kind: 'group' as const, name: `g${i}` }] })), choices, previous, {
    create: add,
    recordingIdFor: () => undefined,
    addRecording: () => {},
    addGroup: (playlistId, parent, name) =>
      Number(db.prepare("INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name) VALUES (?, ?, 0, 'group', ?)").run(playlistId, parent, name).lastInsertRowid)
  })
}
const groups = (playlistId: number | null): unknown[] => (db.prepare('SELECT name FROM playlist_items WHERE playlist_id = ? ORDER BY id').all(playlistId) as { name: string }[]).map((r) => r.name)

describe('importing playlists (NT2, N15)', () => {
  it('Merge adds to the local playlist; Keep both, or no answer, makes a new one', () => {
    const local = add('X')
    expect(run(['X'], { 0: 'merge' })).toEqual({ playlistIds: [local], created: 0 })
    expect(groups(local)).toEqual(['g0'])
    run(['X'], { 0: 'keep-separate' })
    run(['X'])
    expect(names()).toEqual(['X', 'X (imported 2)', 'X (imported 3)'])
    expect(groups(local)).toEqual(['g0'])
  })
  it('two playlists of one name stay two, and importing again pairs each with its own', () => {
    expect(playlistQuestions(db, ['X', 'X'])).toEqual([])
    const { playlistIds } = run(['X', 'X'])
    expect(names()).toEqual(['X', 'X (imported 2)'])
    expect(playlistQuestions(db, ['X', 'X'], playlistIds)).toEqual([
      { index: 0, importedName: 'X', localName: 'X', occurrence: 1 },
      { index: 1, importedName: 'X', localName: 'X (imported 2)', occurrence: 2 }
    ])
    expect(run(['X', 'X'], { 0: 'merge', 1: 'merge' }, playlistIds)).toEqual({ playlistIds, created: 0 })
    expect(playlistIds.map(groups)).toEqual([['g0'], ['g1']])
  })
  it('pairs with what the earlier import made, not with an unrelated playlist of the same name, also after a rename', () => {
    const mine = add('X')
    const { playlistIds } = run(['X', 'X'], { 0: 'keep-separate', 1: 'keep-separate' })
    db.prepare("UPDATE playlists SET name = 'Renamed' WHERE id = ?").run(playlistIds[1])
    expect(playlistQuestions(db, ['X', 'X'], playlistIds).map((q) => q.localName)).toEqual(['X (imported 2)', 'Renamed'])
    run(['X', 'X'], { 0: 'merge', 1: 'merge' }, playlistIds)
    expect([mine, ...playlistIds].map(groups)).toEqual([[], ['g0'], ['g1']])
  })
  it('merges two into one local playlist never, and answers them separately', () => {
    const local = add('X')
    const { playlistIds, created } = run(['X', 'X'], { 0: 'merge', 1: 'merge' })
    expect([playlistIds[0], created]).toEqual([local, 1])
    expect(names()).toEqual(['X', 'X (imported 2)'])
  })
})
