import { describe, expect, it } from 'vitest'
import { deletePlaylistThenReload, restorePlaylistItems, restoreSummary } from './restorePlaylist'

const fail = (message: string) => async (): Promise<never> => {
  throw new Error(message)
}

describe('deletePlaylistThenReload (N107)', () => {
  it('counts a playlist as deleted, and takes it out of view, when only the reload failed', async () => {
    let shown = true
    const result = await deletePlaylistThenReload({ remove: async () => undefined, takeOutOfView: () => (shown = false), reload: fail('disk busy') })
    expect(result.reloadError).toContain('disk busy')
    expect(shown).toBe(false)
  })
  it('rejects, and leaves it in view, when the delete itself failed', async () => {
    let shown = true
    await expect(deletePlaylistThenReload({ remove: fail('locked'), takeOutOfView: () => (shown = false), reload: async () => undefined })).rejects.toThrow('locked')
    expect(shown).toBe(true)
  })
})

describe('restorePlaylistItems (N107)', () => {
  const playlist = { id: 7 } as never
  it('puts the items back before the list is reloaded, and reports a failed reload', async () => {
    const calls: string[] = []
    const { failures } = await restorePlaylistItems({
      create: async () => playlist,
      putBack: async (id) => (calls.push(`items ${id}`), []),
      reload: async () => (calls.push('reload'), fail('disk busy')()),
      open: async (id) => calls.push(`open ${id}`)
    })
    expect(calls).toEqual(['items 7', 'reload', 'open 7'])
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('disk busy')
  })
  it('rejects only when the playlist could not be made', async () => {
    const steps = { putBack: async () => [], reload: async () => undefined, open: async () => undefined }
    await expect(restorePlaylistItems({ ...steps, create: fail('no') })).rejects.toThrow('no')
    expect((await restorePlaylistItems({ ...steps, create: async () => playlist, putBack: fail('half') })).failures).toHaveLength(1)
  })
})

describe('restoreSummary', () => {
  it('says only that it was restored when nothing failed', () => {
    expect(restoreSummary('Mine', [])).toBe('Restored "Mine".')
  })
  it('names the failures, and counts those past the first three', () => {
    expect(restoreSummary('Mine', ['a: x'])).toBe('Restored "Mine" with 1 issue — a: x')
    expect(restoreSummary('Mine', ['a', 'b', 'c', 'd', 'e'])).toBe('Restored "Mine" with 5 issues — a; b; c; and 2 more')
  })
})
