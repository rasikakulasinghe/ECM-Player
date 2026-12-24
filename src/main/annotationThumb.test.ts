import { describe, expect, it } from 'vitest'
import { refreshThumbnailWith } from './annotationThumb'

/** A pretend cache folder: file name to content. `regenerate` writes 'new' unless told otherwise. */
async function refresh(files: Record<string, string>, regenerate?: () => Promise<string | null>, lockedRename = false): Promise<{ files: Record<string, string>; set: string[] }> {
  const set: string[] = []
  const run = refreshThumbnailWith({
    cachedPath: 'c.jpg',
    exists: (p) => p in files,
    rename: (from, to) => {
      if (lockedRename) throw new Error('EBUSY')
      files[to] = files[from]
      delete files[from]
    },
    remove: (p) => void delete files[p],
    regenerate:
      regenerate ??
      (async () => {
        // Like the real cache, a file already there is used as it is.
        files['c.jpg'] ??= 'new'
        return 'c.jpg'
      }),
    setThumb: (p) => set.push(p)
  })
  await run.catch(() => undefined)
  return { files, set }
}

describe('refreshThumbnailWith', () => {
  it('replaces the stale thumbnail and leaves nothing else behind', async () => {
    expect(await refresh({ 'c.jpg': 'old' })).toEqual({ files: { 'c.jpg': 'new' }, set: ['c.jpg'] })
  })
  it('keeps the old one, and never writes NULL, when a new one cannot be made (N26)', async () => {
    expect(await refresh({ 'c.jpg': 'old' }, async () => null)).toEqual({ files: { 'c.jpg': 'old' }, set: [] })
    expect(await refresh({ 'c.jpg': 'old' }, () => Promise.reject(new Error('ffmpeg')))).toEqual({ files: { 'c.jpg': 'old' }, set: [] })
  })
  it('still tries when the old file is locked', async () => {
    expect((await refresh({ 'c.jpg': 'old' }, undefined, true)).set).toEqual(['c.jpg'])
  })
})
