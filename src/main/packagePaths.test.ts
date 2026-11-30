import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  findUnsafeManifestEntry,
  isOutside,
  isSafeRelativePath,
  isValidChecksumKey,
  isValidExportId,
  isValidPlaylistFileName,
  safeFolderName,
  safePackagePath
} from './packagePaths'

const ROOT = resolve('pkg-root')
const UUID = '3f2b8c1e-9a4d-4e6f-8b7a-0c1d2e3f4a5b'

describe('isSafeRelativePath', () => {
  it.each(['media/pl/P01/video/1_a.mp4', 'annotations/12.png', 'playlists/Teaching.json', 'media/Smith Jr./x.mp4'])(
    'accepts %s',
    (p) => expect(isSafeRelativePath(p)).toBe(true)
  )

  it.each([
    '',
    '..',
    '../x',
    'media/../../x',
    'media\\..\\..\\x',
    'media/a/../../x',
    'media/.. /x',
    'media/../x',
    'media/./x',
    'media//x',
    '/etc/passwd',
    '\\\\server\\share\\x',
    'C:/Windows/x',
    'C:x',
    'media/a:stream',
    'media/a\0b'
  ])('rejects %j', (p) => expect(isSafeRelativePath(p)).toBe(false))

  it('rejects non-strings', () => {
    expect(isSafeRelativePath(undefined)).toBe(false)
    expect(isSafeRelativePath(42)).toBe(false)
  })
})

describe('safePackagePath', () => {
  it('resolves a plain key inside the root', () => {
    expect(safePackagePath(ROOT, 'media/P01/a.mp4')).toBe(join(ROOT, 'media', 'P01', 'a.mp4'))
  })

  it('returns null for traversal, absolute and drive paths', () => {
    for (const bad of ['../outside.txt', 'media/../../outside.txt', resolve('elsewhere'), 'D:/x', '..']) {
      expect(safePackagePath(ROOT, bad)).toBeNull()
    }
  })
})

describe('isOutside', () => {
  it('treats the parent itself and its subfolders as inside', () => {
    expect(isOutside(ROOT, ROOT)).toBe(false)
    expect(isOutside(ROOT, join(ROOT, 'sub'))).toBe(false)
  })

  it('treats a subfolder whose name starts with ".." as inside (E-41)', () => {
    expect(isOutside(ROOT, join(ROOT, '..backup'))).toBe(false)
  })

  it('treats siblings and parents as outside', () => {
    expect(isOutside(ROOT, resolve(ROOT, '..', 'other'))).toBe(true)
    expect(isOutside(ROOT, resolve(ROOT, '..'))).toBe(true)
  })

  it('treats another drive as outside', () => {
    if (process.platform !== 'win32') return
    const otherDrive = ROOT.toUpperCase().startsWith('Z:') ? 'Y:/x' : 'Z:/x'
    expect(isOutside(ROOT, otherDrive)).toBe(true)
  })
})

describe('manifest validators', () => {
  it('checks exportId is a UUID', () => {
    expect(isValidExportId(UUID)).toBe(true)
    expect(isValidExportId('../../evil')).toBe(false)
    expect(isValidExportId(undefined)).toBe(false)
  })

  it('checks playlist file names', () => {
    expect(isValidPlaylistFileName('playlists/Teaching cases.json')).toBe(true)
    expect(isValidPlaylistFileName('playlists/../../x.json')).toBe(false)
    expect(isValidPlaylistFileName('playlists/a/b.json')).toBe(false)
    expect(isValidPlaylistFileName('other/a.json')).toBe(false)
    expect(isValidPlaylistFileName('playlists/...json')).toBe(true)
    expect(isValidPlaylistFileName('playlists/a.txt')).toBe(false)
  })

  it('checks checksum keys', () => {
    expect(isValidChecksumKey('media/pl/P01/video/1_a.mp4')).toBe(true)
    expect(isValidChecksumKey('annotations/7.png')).toBe(true)
    expect(isValidChecksumKey('annotations/../7.png')).toBe(false)
    expect(isValidChecksumKey('media/../../secret')).toBe(false)
    expect(isValidChecksumKey('export.json')).toBe(false)
    expect(isValidChecksumKey('media/')).toBe(false)
  })

  it('finds the first unsafe entry, or null for a genuine manifest', () => {
    const good = {
      exportId: UUID,
      playlists: [{ name: 'A', fileName: 'playlists/A.json' }],
      checksums: { 'media/A/P01/video/1_a.mp4': 'abc', 'annotations/1.png': 'def' }
    }
    expect(findUnsafeManifestEntry(good)).toBeNull()
    expect(findUnsafeManifestEntry({ exportId: UUID, playlists: [] })).toBeNull() // legacy: no checksums
    expect(findUnsafeManifestEntry({ ...good, exportId: '..' })).toBe('exportId')
    expect(findUnsafeManifestEntry({ ...good, playlists: [{ fileName: '../../x.json' }] })).toBe('playlist file')
    expect(findUnsafeManifestEntry({ ...good, playlists: 'x' })).toBe('playlists')
    expect(findUnsafeManifestEntry({ ...good, checksums: { '../../../Users/x/.ssh/id_rsa': '' } })).toBe('file')
    expect(findUnsafeManifestEntry({ ...good, checksums: null })).toBe('checksums')
  })
})

describe('safeFolderName (E-42)', () => {
  it.each([
    ['Alvarez, Maria', 'Alvarez, Maria'],
    ['.', 'Patient'],
    ['..', 'Patient'],
    ['  ', 'Patient'],
    ['../../etc', '....etc'],
    ['Smith Jr.', 'Smith Jr'],
    ['CON', '_CON'],
    ['lpt1.txt', '_lpt1.txt'],
    ['Unlinked files', 'Unlinked files (patient)'],
    ['a\u0001b', 'ab']
  ])('%j -> %j', (input, expected) => expect(safeFolderName(input)).toBe(expected))
})
