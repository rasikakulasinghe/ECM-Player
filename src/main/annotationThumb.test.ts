import { describe, expect, it } from 'vitest'
import { refreshThumbnailWith } from './annotationThumb'

describe('refreshThumbnailWith', () => {
  it('deletes the stale file before regenerating, then points the row at the new one', async () => {
    const log: string[] = []
    await refreshThumbnailWith({
      cachedPath: 'c.jpg',
      exists: () => true,
      remove: (p) => log.push(`remove ${p}`),
      regenerate: async () => {
        log.push('regenerate')
        return 'new.jpg'
      },
      setThumb: (p) => log.push(`set ${p}`)
    })
    expect(log).toEqual(['remove c.jpg', 'regenerate', 'set new.jpg'])
  })
  it('never writes NULL when regeneration fails', async () => {
    const set: string[] = []
    await refreshThumbnailWith({ cachedPath: 'c.jpg', exists: () => false, remove: () => {}, regenerate: async () => null, setThumb: (p) => set.push(p) })
    expect(set).toEqual([])
  })
  it('still regenerates when the old file is locked', async () => {
    const set: string[] = []
    await refreshThumbnailWith({
      cachedPath: 'c.jpg',
      exists: () => true,
      remove: () => {
        throw new Error('EBUSY')
      },
      regenerate: async () => 'new.jpg',
      setThumb: (p) => set.push(p)
    })
    expect(set).toEqual(['new.jpg'])
  })
})
