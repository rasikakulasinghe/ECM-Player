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
    const hits = await searchFolders({ roots: [R], query: 'echo APICAL', readdir: fs.readdir })
    expect(hits.map((h) => h.fileName)).toEqual(['apical 4ch.avi', 'apical.png'])
    expect(hits[0]).toMatchObject({ path: p('echo', 'apical 4ch.avi'), relPath: join('echo', 'apical 4ch.avi'), root: R, kind: 'video' })
    expect(hits[1].kind).toBe('image')
  })

  it('returns nothing when no folders are chosen (library results only)', async () => {
    const fs = fakeFs({ [R]: ['clip.mp4'] })
    expect(await searchFolders({ roots: [], query: 'clip', readdir: fs.readdir })).toEqual([])
    expect(fs.reads).toEqual([])
  })

  it('returns nothing for an empty query without reading', async () => {
    const fs = fakeFs({ [R]: ['a.mp4'] })
    expect(await searchFolders({ roots: [R], query: '  ', readdir: fs.readdir })).toEqual([])
    expect(fs.reads).toEqual([])
  })

  it('skips dot and $ folders, and excluded (library) paths', async () => {
    const fs = fakeFs({
      [R]: ['.cache/', '$Recycle.Bin/', 'ok/', 'clip.mp4'],
      [p('.cache')]: ['clip.mp4'],
      [p('$Recycle.Bin')]: ['clip.mp4'],
      [p('ok')]: ['clip.mp4']
    })
    const hits = await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, isExcluded: (x) => x === p('clip.mp4') })
    expect(hits.map((h) => h.path)).toEqual([p('ok', 'clip.mp4')])
    expect(fs.reads).not.toContain(p('.cache'))
  })

  it('reads no deeper than maxDepth', async () => {
    const fs = fakeFs({ [R]: ['a/', 'clip0.mp4'], [p('a')]: ['b/', 'clip1.mp4'], [p('a', 'b')]: ['clip2.mp4'] })
    const hits = await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 1, maxEntries: 100, maxHits: 100 } })
    expect(hits.map((h) => h.fileName)).toEqual(['clip0.mp4', 'clip1.mp4'])
  })

  it('stops at maxHits and maxEntries', async () => {
    const many = Array.from({ length: 30 }, (_, i) => `clip${i}.mp4`)
    const fs = fakeFs({ [R]: many })
    expect(await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 4, maxEntries: 100, maxHits: 5 } })).toHaveLength(5)
    expect(await searchFolders({ roots: [R], query: 'clip', readdir: fs.readdir, limits: { maxDepth: 4, maxEntries: 7, maxHits: 100 } })).toHaveLength(7)
  })

  it('survives an unreadable folder and de-duplicates repeated roots', async () => {
    const fs = fakeFs({ [R]: ['locked/', 'clip.mp4'] })
    const hits = await searchFolders({ roots: [R, R, p('missing')], query: 'clip', readdir: fs.readdir })
    expect(hits.map((h) => h.path)).toEqual([p('clip.mp4')])
  })
})
