import { describe, expect, it, vi } from 'vitest'
import type { PlaylistDetail, PlaylistItemNode } from '@shared/types'
import { itemCopy, playlistCopy } from './playlistUndo'

const node = (id: number, kind: string, children: PlaylistItemNode[] = []): PlaylistItemNode => ({ id, kind, children }) as unknown as PlaylistItemNode
const full = { id: 1, items: [node(1, 'group', [node(2, 'group', [node(3, 'recording'), node(4, 'recording')])])] } as unknown as PlaylistDetail

describe('what Undo puts back', () => {
  it('asks for the hidden items of a deleted playlist (NT28)', async () => {
    const read = vi.fn(async () => full)
    expect(await playlistCopy(read, 1)).toBe(full)
    expect(read).toHaveBeenCalledWith(1, { includeHidden: true })
    expect(await playlistCopy(() => Promise.reject(new Error('x')), 1)).toBeNull()
  })
  it('keeps the missing recordings of a removed group (NT38)', async () => {
    const shown = node(2, 'group', [node(3, 'recording')])
    const copy = await itemCopy(async () => full, 1, shown)
    expect(copy.complete).toBe(true)
    expect(copy.node.children.map((c) => c.id)).toEqual([3, 4])
    // Says so when they could not be read.
    expect(await itemCopy(() => Promise.reject(new Error('x')), 1, shown)).toEqual({ node: shown, complete: false })
  })
})
