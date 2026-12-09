import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPathList, partitionDroppedPaths, pathKind, type PathKind } from './droppedPaths'

const kinds: Record<string, PathKind> = {
  'C:\\x\\a.mp4': 'file',
  'C:\\x\\scan.dcm': 'file',
  'D:\\visit': 'directory',
  'C:\\x\\gone.mp4': 'missing',
  '\\\\.\\pipe\\p': 'other'
}

describe('partitionDroppedPaths', () => {
  it('passes files on in drop order and reports folders and unreadable paths', async () => {
    const r = await partitionDroppedPaths(['C:\\x\\a.mp4', 'D:\\visit', 'C:\\x\\scan.dcm', 'C:\\x\\gone.mp4', '\\\\.\\pipe\\p'], async (p) => kinds[p])
    expect(r.files).toEqual(['C:\\x\\a.mp4', 'C:\\x\\scan.dcm'])
    expect(r.skipped).toEqual(['visit: drop files, not folders', 'gone.mp4: could not read this file', 'p: could not read this file'])
  })
  it('names a drive root by its path', async () => {
    expect((await partitionDroppedPaths(['D:\\'], async () => 'directory')).skipped[0]).toBe('D:\\: drop files, not folders')
  })
})

describe('pathKind on disk', () => {
  it('tells files, folders and missing paths apart, and the partition reports the folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ecm-drop-'))
    const file = join(dir, 'a.mp4')
    const sub = join(dir, 'visit')
    writeFileSync(file, 'x')
    mkdirSync(sub)
    expect(await pathKind(file)).toBe('file')
    expect(await pathKind(sub)).toBe('directory')
    expect(await pathKind(join(dir, 'gone.mp4'))).toBe('missing')
    const r = await partitionDroppedPaths([file, sub], pathKind)
    expect(r.files).toEqual([file])
    expect(r.skipped).toEqual(['visit: drop files, not folders'])
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('isPathList', () => {
  it('accepts absolute path strings only', () => {
    expect(isPathList(['C:\\x\\a.mp4'])).toBe(true)
    expect(isPathList([])).toBe(true)
    expect(isPathList(['a.mp4'])).toBe(false)
    expect(isPathList([''])).toBe(false)
    expect(isPathList([1])).toBe(false)
    expect(isPathList('C:\\x\\a.mp4')).toBe(false)
  })
})
