import { describe, expect, it } from 'vitest'
import { everyConflictAnswered, filesLeftOutGroups, leftOutMessage, verifyHeading } from './importCheck'

describe('filesLeftOutGroups (N128)', () => {
  it('says nothing when every file was imported', () => {
    expect(filesLeftOutGroups([])).toEqual([])
  })
  it('counts and names the files per reason', () => {
    expect(
      filesLeftOutGroups([
        { relativePath: 'media/a/1.mp4', why: 'missing' },
        { relativePath: 'media/a/2.mp4', why: 'damaged' },
        { relativePath: 'media/a/7.mp4', why: 'unreadable' },
        { relativePath: 'media/b/3.mp4', why: 'missing' },
        { relativePath: 'media/b/4.png', why: 'drawings' },
        { relativePath: 'media/b/5.txt', why: 'unsupported' },
        { relativePath: 'media/b/6.txt', why: 'unsupported' }
      ])
    ).toEqual([
      { title: '1 file left out (damaged)', relativePaths: ['media/a/2.mp4'] },
      { title: '1 file left out (could not be read)', relativePaths: ['media/a/7.mp4'] },
      { title: '2 files left out (missing from the export)', relativePaths: ['media/a/1.mp4', 'media/b/3.mp4'] },
      { title: '2 files left out (a kind of file the app does not keep)', relativePaths: ['media/b/5.txt', 'media/b/6.txt'] },
      { title: '1 picture imported without editable drawings (damaged or missing)', relativePaths: ['media/b/4.png'] }
    ])
  })
})

const file = { relativePath: 'media/a/1_x.mp4', status: 'ok' as const }

describe('verifyHeading (N2)', () => {
  it('says verified only when every file was checked', () => {
    expect(verifyHeading({ ok: true, badFileCount: 0, unverifiedCount: 0, files: [file] })).toBe('All files verified.')
    expect(verifyHeading({ ok: false, badFileCount: 0, unverifiedCount: 2, files: [file, file] })).toBe('2 files could not be verified.')
    expect(verifyHeading({ ok: false, badFileCount: 1, unverifiedCount: 1, files: [file, file] })).toBe('1 file damaged or missing · 1 file could not be verified.')
    expect(verifyHeading({ ok: false, badFileCount: 0, unverifiedCount: 0, files: [] })).toBe('This package holds no recordings.')
  })
})

describe('leftOutMessage (N2)', () => {
  it('counts notes and bookmarks', () => {
    expect(leftOutMessage({ notesLeftOut: 0, bookmarksLeftOut: 0 })).toBeNull()
    expect(leftOutMessage({ notesLeftOut: 2, bookmarksLeftOut: 1 })).toMatch(/^2 notes and 1 bookmark were left out:/)
    expect(leftOutMessage({ notesLeftOut: 0, bookmarksLeftOut: 1 })).toMatch(/^1 bookmark was left out:/)
  })
})

it('everyConflictAnswered waits for each patient and playlist (NT39)', () => {
  const conflicts = { patientConflicts: [{ importedId: 'P1' }, { importedId: 'P2' }], playlistConflicts: [{ index: 0 }] }
  expect(everyConflictAnswered(null, {}, {})).toBe(true)
  expect(everyConflictAnswered(conflicts, { P1: 'merge' }, { 0: 'merge' })).toBe(false)
  expect(everyConflictAnswered(conflicts, { P1: 'merge', P2: 'keep-separate' }, {})).toBe(false)
  expect(everyConflictAnswered(conflicts, { P1: 'merge', P2: 'keep-separate' }, { 0: 'merge' })).toBe(true)
})
