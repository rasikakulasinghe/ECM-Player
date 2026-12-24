import { describe, expect, it } from 'vitest'
import {
  addSource, addSources,
  checkNewSource,
  firstExistingSource,
  insertSource,
  isInside,
  readSourceFolders,
  removeSource,
  restoreSource,
  samePath,
  scannableUnder,
  sourceOf,
  visibleAssessment
} from './sourceFolders'

const settings = (values: Record<string, string>) => (key: string) => values[key] ?? null

describe('readSourceFolders (M4)', () => {
  it('is empty with neither a list nor an old data folder', () => {
    expect(readSourceFolders(settings({}))).toEqual([])
  })

  it('makes an old single data folder the first source', () => {
    expect(readSourceFolders(settings({ root_folder: 'D:\\Echo' }))).toEqual(['D:\\Echo'])
  })

  it('prefers the stored list, even an empty one, over the old data folder', () => {
    expect(readSourceFolders(settings({ root_folder: 'D:\\Echo', source_folders: '["E:\\\\Cath","D:\\\\Echo"]' }))).toEqual(['E:\\Cath', 'D:\\Echo'])
    expect(readSourceFolders(settings({ root_folder: 'D:\\Echo', source_folders: '[]' }))).toEqual([])
  })

  it('drops garbage, empty strings and duplicates', () => {
    expect(readSourceFolders(settings({ source_folders: 'nope' }))).toEqual([])
    expect(readSourceFolders(settings({ source_folders: '{"a":1}' }))).toEqual([])
    expect(readSourceFolders(settings({ source_folders: '["/a", "", 3, "/a", "/b"]' }))).toEqual(['/a', '/b'])
  })
})

describe('path comparison', () => {
  it('ignores case, separators and a trailing separator on Windows only', () => {
    expect(samePath('D:\\Echo', 'd:/echo/', 'win32')).toBe(true)
    expect(samePath('/data/Echo', '/data/echo', 'linux')).toBe(false)
    expect(samePath('/data/echo/', '/data/echo', 'linux')).toBe(true)
  })

  it('treats a folder as inside its parent but not inside a sibling with a longer name', () => {
    expect(isInside('D:\\Echo', 'D:\\Echo\\2026', 'win32')).toBe(true)
    expect(isInside('D:\\Echo', 'D:\\Echo2', 'win32')).toBe(false)
    expect(isInside('D:\\Echo', 'D:\\Echo', 'win32')).toBe(false)
    expect(isInside('D:\\', 'D:\\Echo', 'win32')).toBe(true)
    expect(isInside('/', '/data', 'linux')).toBe(true)
  })
})

describe('checkNewSource (M2)', () => {
  const list = ['D:\\Echo']
  it('accepts a separate folder', () => {
    expect(checkNewSource(list, 'E:\\Cath', 'win32')).toBeNull()
    expect(checkNewSource([], 'E:\\Cath', 'win32')).toBeNull()
  })

  it('refuses the same folder, a folder inside a source, and a parent of a source', () => {
    expect(checkNewSource(list, 'd:\\echo\\', 'win32')).toMatch(/already a source/)
    expect(checkNewSource(list, 'D:\\Echo\\2026', 'win32')).toMatch(/inside a source/)
    expect(checkNewSource(list, 'D:\\', 'win32')).toMatch(/holds a source/)
  })
})

describe('addSource (M1, M2)', () => {
  it('appends a separate folder after the existing sources', () => {
    expect(addSource(['D:\\Echo'], 'E:\\Cath', 'win32')).toEqual({ list: ['D:\\Echo', 'E:\\Cath'], refused: null })
  })

  it('leaves the list unchanged when the folder is refused', () => {
    const result = addSource(['D:\\Echo'], 'D:\\Echo\\2026', 'win32')
    expect(result.list).toEqual(['D:\\Echo'])
    expect(result.refused).toMatch(/inside a source/)
  })
})

describe('sourceOf', () => {
  it('finds the source a path lies in', () => {
    const list = ['D:\\Echo', 'E:\\Cath']
    expect(sourceOf('e:\\cath\\1_2_A_20260101\\a.mp4', list, 'win32')).toBe('E:\\Cath')
    expect(sourceOf('F:\\Other\\a.mp4', list, 'win32')).toBeNull()
  })
})

describe('visibleAssessment (M3, M6)', () => {
  const list = ['D:\\Echo']
  it('always shows a visit with no source', () => {
    expect(visibleAssessment({ source_folder: null }, [], 'win32')).toBe(true)
    expect(visibleAssessment({ source_folder: null }, list, 'win32')).toBe(true)
  })

  it('shows a scanned visit only while its source is listed', () => {
    expect(visibleAssessment({ source_folder: 'd:/echo' }, list, 'win32')).toBe(true)
    expect(visibleAssessment({ source_folder: 'E:\\Cath' }, list, 'win32')).toBe(false)
  })
})

describe('remove and restore (M3 Undo)', () => {
  it('puts a removed source back at its old place', () => {
    const list = ['A', 'B', 'C']
    const removed = removeSource(list, 'B', 'linux')
    expect(removed).toEqual({ list: ['A', 'C'], index: 1 })
    expect(insertSource(removed.list, 'B', removed.index, 'linux')).toEqual(['A', 'B', 'C'])
  })

  it('reports -1 for a folder not listed, and never inserts a duplicate', () => {
    expect(removeSource(['A'], 'B', 'linux')).toEqual({ list: ['A'], index: -1 })
    expect(insertSource(['A', 'B'], 'B', 0, 'linux')).toEqual(['A', 'B'])
  })

  it('clamps an out-of-range place to the ends', () => {
    expect(insertSource(['A'], 'B', 9, 'linux')).toEqual(['A', 'B'])
    expect(insertSource(['A'], 'B', -3, 'linux')).toEqual(['B', 'A'])
  })
})

describe('firstExistingSource', () => {
  it('skips a source on a drive that is gone', () => {
    expect(firstExistingSource(['X:\\Gone', 'D:\\Echo'], (p) => p === 'D:\\Echo')).toBe('D:\\Echo')
    expect(firstExistingSource(['X:\\Gone'], () => false)).toBeNull()
  })
})

describe('scannableUnder (M4, M6)', () => {
  it('is true for a visit a scan of the source would find', () => {
    expect(scannableUnder('D:\\Echo', 'D:\\Echo\\09-12-2026\\1_2_A_20261209', 'win32')).toBe(true)
    expect(scannableUnder('D:\\', 'D:\\1_2_A_20261209', 'win32')).toBe(true)
  })

  it('is false outside the source or inside one of the app folders', () => {
    expect(scannableUnder('D:\\Echo', 'E:\\1_2_A_20261209', 'win32')).toBe(false)
    expect(scannableUnder('D:\\Echo', 'D:\\Echo\\_Imported\\x\\1_2_A_20261209', 'win32')).toBe(false)
    expect(scannableUnder('/data', '/data/converted/1_2_A_20261209', 'linux')).toBe(false)
  })
})

describe('scannableUnder: only what a scan finds (N17)', () => {
  it('accepts a source that is itself a patient folder (N19)', () => {
    expect(scannableUnder('D:\\1_2_A', 'd:\\1_2_A\\', 'win32')).toBe(true)
    expect(scannableUnder('D:\\Data', 'D:\\Data', 'win32')).toBe(false)
  })
  const under = (path: string): boolean => scannableUnder('D:\\Data', path, 'win32')
  it('refuses a folder without a patient name, one too deep, and one inside a hidden or patient folder', () => {
    expect(under('D:\\Data\\Misc')).toBe(false)
    expect(under('D:\\Data\\a\\b\\1_2_A')).toBe(true)
    expect(under('D:\\Data\\a\\b\\c\\1_2_A')).toBe(false)
    expect(under('D:\\Data\\$RECYCLE.BIN\\1_2_A')).toBe(false)
    expect(under('D:\\Data\\1_2_A\\3_4_B')).toBe(false)
  })
})

describe('restoreSource (NT25)', () => {
  it('puts the folder back, and refuses one that a newer source overlaps', () => {
    expect(restoreSource(['C:\\b'], 'C:\\a', 0, 'win32')).toEqual(['C:\\a', 'C:\\b'])
    expect(restoreSource(['C:\\A'], 'c:\\a', 0, 'win32')).toEqual(['C:\\A'])
    expect(() => restoreSource(['C:\\a\\sub'], 'C:\\a', 0, 'win32')).toThrow('holds a source')
    expect(() => restoreSource(['C:\\'], 'C:\\a', 0, 'win32')).toThrow('inside a source')
  })
})

it('addSources goes on after a folder that is refused or cannot be saved (N68)', () => {
  let stored = ['D:\\A']
  const save = (list: string[]): void => {
    if (list.at(-1) === 'D:\\Bad') throw new Error('disk full')
    stored = list
  }
  const result = addSources(['D:\\A', 'D:\\Bad', 'D:\\B'], { read: () => stored, save }, 'win32')
  expect(result.added).toEqual(['D:\\B'])
  expect(result.refusals).toHaveLength(2)
  expect(result.refusals[1]).toBe('Bad: It could not be added.')
  expect(stored).toEqual(['D:\\A', 'D:\\B'])
})
