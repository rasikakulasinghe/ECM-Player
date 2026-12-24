import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { searchFolders, type DirEntry } from './folderSearch'

/** A fake file system: folder path -> entries (names ending in '/' are folders). */
function fakeFs(tree: Record<string, string[]>): { readdir: (dir: string) => Promise<DirEntry[]>; reads: string[] } {
  const reads: string[] = []
  return {
    reads,
    readdir: async (dir) => {
      reads.push(dir)
      const names = tree[dir]
      if (!names) throw new Error('ENOENT')
      return names.map((n) => (n.endsWith('/') ? { name: n.slice(0, -1), isDirectory: true, isFile: false } : { name: n, isDirectory: false, isFile: true }))
    }
  }
}

const R = join('/', 'pc')
const p = (...parts: string[]): string => join(R, ...parts)

describe('searchFolders', () => {
  it('finds media files whose relative path matches every word', async () => {
    const fs = fakeFs({
      [R]: ['echo/', 'notes.txt', 'lad stent.mp4'],
      [p('echo')]: ['apical 4ch.avi', 'report.pdf', 'apical.png']
    })
    const { hits } = await searchFolders({ roots: [R], query: 'echo APICAL', readdir: fs.readdir })
    expect(hits.map((h) => h.fileName)).toEqual(['apical 4ch.avi', 'apical.png'])
    expect(hits[0]).toMatchObject({ path: p('echo', 'apical 4ch.avi'), relPath: join('echo', 'apical 4ch.avi'), root: R, kind: 'video' })
    expect(hits[1].kind).toBe('image')
  })

  it('returns nothing when no folders are chosen (library results only)', async () => {
    const fs = fakeFs({ [R]: ['clip.mp4'] })
    expect(await searchFolders({ roots: [], query: 'clip', readdir: fs.readdir })).toEqual({ hits: [], truncated: false })
    expect(fs.reads).toEqual([])
  })

  it('returns nothing for an empty query without reading', async () => {
    const fs = fakeFs({ [R]: ['a.mp4'] })
    expect(await searchFolders({ roots: [R], query: '  ', readdir: fs.readdir })).toEqual({ hits: [], truncated: false })
    expect(fs.reads).toEqual([])
  })

  it('skips dot and $ folders, and excluded (library) paths', async () => {
    const fs = fakeFs({
      [R]: ['.cache/', '$Recycle.Bin/', 'ok/', 'clip.mp4'],
      [p('.cache')]: ['clip.mp4'],
      [p('$Recycle.Bin')]: ['clip.mp4'],
      [p('ok')]: ['clip.mp4']
    })
    const { hits } = await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, isExcluded: (x) => x === p('clip.mp4') })
    expect(hits.map((h) => h.path)).toEqual([p('ok', 'clip.mp4')])
    expect(fs.reads).not.toContain(p('.cache'))
  })

  it('reads no deeper than maxDepth', async () => {
    const fs = fakeFs({ [R]: ['a/', 'clip0.mp4'], [p('a')]: ['b/', 'clip1.mp4'], [p('a', 'b')]: ['clip2.mp4'] })
    const { hits } = await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 1, maxEntries: 100, maxHits: 100 } })
    expect(hits.map((h) => h.fileName)).toEqual(['clip0.mp4', 'clip1.mp4'])
  })

  it('stops at maxHits and maxEntries', async () => {
    const many = Array.from({ length: 30 }, (_, i) => `clip${i}.mp4`)
    const fs = fakeFs({ [R]: many })
    expect(await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 4, maxEntries: 100, maxHits: 5 } })).toMatchObject({ hits: { length: 5 }, truncated: true })
    expect(await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 4, maxEntries: 7, maxHits: 100 } })).toMatchObject({ hits: { length: 7 }, truncated: true })
    expect(await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 4, maxEntries: 30, maxHits: 30 } })).toMatchObject({ hits: { length: 30 }, truncated: false })
  })

  it('survives an unreadable folder and de-duplicates repeated roots', async () => {
    const fs = fakeFs({ [R]: ['locked/', 'clip.mp4'] })
    const { hits } = await searchFolders({ roots: [R, R, p('missing')], query: 'clip', readdir: fs.readdir })
    expect(hits.map((h) => h.path)).toEqual([p('clip.mp4')])
  })
})

describe('several chosen folders (N24)', () => {
  it('gives each its own limits, and says when one was cut short', async () => {
    const big = join('/', 'big')
    const fs = fakeFs({ [big]: Array.from({ length: 30 }, (_, i) => `clip${i}.mp4`), [R]: ['clip.mp4'] })
    const { hits, truncated } = await searchFolders({ roots: [big, R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 4, maxEntries: 10, maxHits: 5 } })
    expect(hits.map((h) => h.path)).toContain(p('clip.mp4'))
    expect(hits).toHaveLength(6)
    expect(truncated).toBe(true)
  })
  it('says so when folders lie deeper than it looks', async () => {
    const fs = fakeFs({ [R]: ['a/'], [p('a')]: ['b/'] })
    expect(await searchFolders({ roots: [R], query: 'x', readdir: fs.readdir, limits: { maxDepth: 1, maxEntries: 9, maxHits: 9 } })).toEqual({ hits: [], truncated: true })
  })
})

it('reads a folder reached through a link once, and leaves out what the library lists under its real path (N24)', async () => {
  const real = new Map([[p('link'), join('/', 'other')], [p('loop'), R]])
  const fs = fakeFs({ [R]: ['clip.mp4', 'link/', 'loop/'], [p('link')]: ['clip2.mp4', 'clip3.mp4'], [p('loop')]: ['clip.mp4', 'link/', 'loop/'] })
  const result = await searchFolders({
    roots: [R],
    query: 'clip',
    readdir: fs.readdir,
    realpath: async (dir) => real.get(dir) ?? dir,
    isExcluded: (path) => path === join('/', 'other', 'clip3.mp4')
  })
  expect(result.hits.map((h) => h.path)).toEqual([p('clip.mp4'), p('link', 'clip2.mp4')])
  expect(result.truncated).toBe(false)
})
