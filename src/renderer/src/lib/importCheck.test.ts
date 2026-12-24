import { describe, expect, it } from 'vitest'
import { leftOutMessage, verifyHeading } from './importCheck'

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
