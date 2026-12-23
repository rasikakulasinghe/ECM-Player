import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPathList, partitionDroppedPaths, pathKind, planDrop, type PathKind } from './droppedPaths'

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

describe('planDrop (guide §12, §15)', () => {
  const tree: Record<string, PathKind> = {
    'C:\\d\\a.mp4': 'file',
    'C:\\d\\b.mp4': 'file',
    'C:\\d\\c.mp4': 'file',
    'C:\\d\\notes.txt': 'file',
    'C:\\d\\gone.mp4': 'missing',
    'C:\\visit': 'directory',
    'C:\\export': 'directory',
    'C:\\patients': 'directory',
    'C:\\empty': 'directory'
  }
  const media: Record<string, string[]> = {
    'C:\\visit': ['C:\\visit\\clip10.mp4', 'C:\\visit\\clip2.mp4', 'C:\\visit\\images\\a.png'],
    'C:\\empty': []
  }
  const deps = {
    platform: 'win32',
    kindOf: async (p: string) => tree[p] ?? 'missing',
    isExportFolder: async (p: string) => p === 'C:\\export',
    holdsPatients: async (p: string) => p === 'C:\\patients',
    listMedia: async (p: string) => ({ files: media[p] ?? [], truncated: false })
  }

  it('D1/D2: dropped files keep drop order', async () => {
    expect(await planDrop(['C:\\d\\c.mp4', 'C:\\d\\a.mp4', 'C:\\d\\b.mp4'], deps)).toEqual({
      sources: [],
      files: ['C:\\d\\c.mp4', 'C:\\d\\a.mp4', 'C:\\d\\b.mp4'],
      skipped: [],
      label: 'Dropped files'
    })
  })

  it('D1: an unreadable file is skipped', async () => {
    const plan = await planDrop(['C:\\d\\gone.mp4'], deps)
    expect(plan).toEqual({ sources: [], files: [], skipped: ['gone.mp4: could not read this file'], label: 'Dropped files' })
  })

  it('D3: a plain folder plays its media in natural path order, named after the folder', async () => {
    expect(await planDrop(['C:\\visit'], deps)).toEqual({
      sources: [],
      files: ['C:\\visit\\clip2.mp4', 'C:\\visit\\clip10.mp4', 'C:\\visit\\images\\a.png'],
      skipped: [],
      label: 'visit'
    })
  })

  it('D4: an export set opens Import, even among other items', async () => {
    expect(await planDrop(['C:\\d\\a.mp4', 'C:\\export'], deps)).toEqual({ import: 'C:\\export', others: 1 })
  })

  it('D5: mixed drop -- folder contents in place of the folder; a source-type folder adds nothing to play', async () => {
    const plan = await planDrop(['C:\\d\\a.mp4', 'C:\\visit', 'C:\\patients', 'C:\\d\\b.mp4'], deps)
    expect(plan).toEqual({
      sources: ['C:\\patients'],
      files: ['C:\\d\\a.mp4', 'C:\\visit\\clip2.mp4', 'C:\\visit\\clip10.mp4', 'C:\\visit\\images\\a.png', 'C:\\d\\b.mp4'],
      skipped: [],
      label: 'Dropped files'
    })
  })

  it('D6: an empty folder is reported; a non-media file is passed on for the import to report', async () => {
    expect(await planDrop(['C:\\empty', 'C:\\d\\notes.txt'], deps)).toEqual({
      sources: [],
      files: ['C:\\d\\notes.txt'],
      skipped: ['empty: no videos or pictures in this folder'],
      label: 'Dropped files'
    })
  })

  it('D8: a folder of patient folders goes to Sources only', async () => {
    expect(await planDrop(['C:\\patients'], deps)).toEqual({ sources: ['C:\\patients'], files: [], skipped: [], label: 'Dropped files' })
  })

  it('drops a file listed twice (case ignored on Windows) and says when a folder listing was cut short', async () => {
    const plan = await planDrop(['C:\\visit', 'C:\\VISIT\\clip2.mp4'], { ...deps, kindOf: async (p: string) => (p === 'C:\\visit' ? 'directory' : 'file'), listMedia: async () => ({ files: media['C:\\visit'], truncated: true }) })
    expect(plan).toEqual({
      sources: [],
      files: ['C:\\visit\\clip2.mp4', 'C:\\visit\\clip10.mp4', 'C:\\visit\\images\\a.png'],
      skipped: ['visit: only part of this folder was looked at (it is very large or deep)'],
      label: 'visit'
    })
  })
})
