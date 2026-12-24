import { describe, expect, it, vi } from 'vitest'
import { addMissing, afterPartialAdd, createLinkedPlaylist, describeLink, describeRescan, idsToAdd, linkFailed } from './playlistAdd'

describe('linkFailed / describeLink (T37)', () => {
  it('only "nothing added, something skipped" is a failed link', () => {
    expect(linkFailed({ added: 0, skipped: ['x'] })).toBe(true)
    expect(linkFailed({ added: 0, skipped: [] })).toBe(false)
    expect(linkFailed({ added: 2, skipped: ['x'] })).toBe(false)
  })
  it('describes the link', () => {
    expect(describeLink({ added: 1, skipped: [] })).toBe('Linked folder added 1 item.')
    expect(describeLink({ added: 3, skipped: ['a', 'b'] })).toBe('Linked folder added 3 items, 2 skipped.')
  })
})

describe('idsToAdd / afterPartialAdd (F85, T36)', () => {
  it('leaves out what the playlist holds now', () => {
    expect(idsToAdd([1, 2, 3], new Set([2]))).toEqual({ add: [1, 3], already: [2] })
  })
  it('unticks and greys out what got in, keeping the failures ticked', () => {
    const r = afterPartialAdd(new Set([1, 2, 3]), new Set([9]), [1, 2])
    expect([...r.selected]).toEqual([3])
    expect([...r.inPlaylist].sort()).toEqual([1, 2, 9])
  })
})

it('describeRescan says what could not be added (N114)', () => {
  expect(describeRescan({ added: 0, skipped: [] })).toBe('No new files found.')
  expect(describeRescan({ added: 1, skipped: [] })).toBe('Found 1 new item.')
  expect(describeRescan({ added: 0, skipped: ['a', 'b'] })).toBe('No new items were added. 2 could not be added.')
})

describe('addMissing (N112)', () => {
  it('adds only what is not there, going on after a failure', async () => {
    const add = vi.fn((id: number) => (id === 2 ? Promise.reject(new Error('x')) : Promise.resolve()))
    const out = await addMissing([1, 2, 3, 4], { present: async () => new Set([1]), add })
    expect(add.mock.calls.map((c) => c[0])).toEqual([2, 3, 4])
    expect(out).toMatchObject({ added: [3, 4], already: [1], failed: [{ id: 2 }] })
  })
  it('adds nothing when the playlist cannot be read', async () => {
    const add = vi.fn()
    expect(await addMissing([1], { present: () => Promise.reject(new Error('x')), add })).toBeNull()
    expect(add).not.toHaveBeenCalled()
  })
})

describe('createLinkedPlaylist (NT42)', () => {
  const run = async (link: () => Promise<{ added: number; skipped: string[] }>, remove = vi.fn(async () => undefined as unknown)): Promise<[unknown, number]> => [
    await createLinkedPlaylist({ create: async () => ({ id: 7 }), link, remove }),
    remove.mock.calls.length
  ]
  it('keeps the playlist once linked, also from an empty folder', async () => {
    expect(await run(async () => ({ added: 0, skipped: [] }))).toEqual([{ ok: true, id: 7, result: { added: 0, skipped: [] } }, 0])
  })
  it('removes it when linking failed, and says when it could not', async () => {
    expect(await run(async () => ({ added: 0, skipped: ['x'] }))).toMatchObject([{ ok: false, kept: false }, 1])
    expect(await run(() => Promise.reject(new Error('x')), vi.fn(() => Promise.reject(new Error('y'))))).toMatchObject([{ ok: false, kept: true }, 1])
  })
  it('has nothing to remove when creating failed', async () => {
    const remove = vi.fn(async () => undefined)
    expect(await createLinkedPlaylist({ create: () => Promise.reject(new Error('x')), link: vi.fn(), remove })).toMatchObject({ ok: false, kept: false })
    expect(remove).not.toHaveBeenCalled()
  })
})
