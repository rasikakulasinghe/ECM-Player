import { describe, expect, it } from 'vitest'
import { findOrphanedBaseNames, mayDeleteReplacedBase } from './annotationBases'

const DAY = 24 * 60 * 60 * 1000
const NOW = 10 * DAY
const old = (name: string) => ({ name, mtimeMs: NOW - 2 * DAY })

describe('findOrphanedBaseNames', () => {
  it('returns old unreferenced PNGs only', () => {
    const files = [old('a.png'), old('b.png'), old('notes.txt')]
    expect(findOrphanedBaseNames(files, ['C:\\Users\\x\\AppData\\annotation-bases\\a.png'], NOW, DAY)).toEqual(['b.png'])
  })

  it('matches by file name, so a relocated userData path keeps live bases', () => {
    const files = [old('a.png')]
    expect(findOrphanedBaseNames(files, ['E:/OldProfile/ECM Player/annotation-bases/a.png'], NOW, DAY)).toEqual([])
  })

  it('matches case-insensitively', () => {
    expect(findOrphanedBaseNames([old('ABC.PNG')], ['/data/annotation-bases/abc.png'], NOW, DAY)).toEqual([])
  })

  it('deletes nothing when no base is referenced at all (empty or reset database)', () => {
    expect(findOrphanedBaseNames([old('a.png'), old('b.png')], [], NOW, DAY)).toEqual([])
  })

  it('keeps files younger than the minimum age (a save may be mid-write)', () => {
    const files = [{ name: 'fresh.png', mtimeMs: NOW - 1000 }, old('stale.png')]
    expect(findOrphanedBaseNames(files, ['/x/keep.png'], NOW, DAY)).toEqual(['stale.png'])
  })
})

describe('mayDeleteReplacedBase', () => {
  const replaced = { previousBase: '/b/old.png', newBase: '/b/new.png', unsavedToDisk: false }
  it('lets a replaced base go once the new row is on disk', () => {
    expect(mayDeleteReplacedBase(replaced)).toBe(true)
  })
  it('keeps the clean base while the new row is only in memory (N3)', () => {
    expect(mayDeleteReplacedBase({ ...replaced, unsavedToDisk: true })).toBe(false)
  })
  it('keeps a base still in use, or inside a transaction that may roll back', () => {
    expect(mayDeleteReplacedBase({ ...replaced, newBase: '/b/old.png' })).toBe(false)
    expect(mayDeleteReplacedBase({ ...replaced, previousBase: null })).toBe(false)
    expect(mayDeleteReplacedBase({ ...replaced, keepReplacedBase: true })).toBe(false)
  })
})
