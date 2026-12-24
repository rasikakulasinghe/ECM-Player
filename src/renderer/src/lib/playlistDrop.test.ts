import { describe, expect, it } from 'vitest'
import type { PlaylistItemNode } from '@shared/types'
import { dropMove, dropZone, focusAfterRemove } from './playlistDrop'

const node = (id: number, children?: PlaylistItemNode[]): PlaylistItemNode => ({ id, kind: children ? 'group' : 'recording', children: children ?? [] }) as unknown as PlaylistItemNode
// 1, 2, group 3 (31, 32, group 33), group 4 (empty)
const items = [node(1), node(2), node(3, [node(31), node(32), node(33, [])]), node(4, [])]

describe('dropMove', () => {
  it('reorders in front of and behind another item (N109)', () => {
    expect(dropMove(items, 2, 1, 'before')).toEqual({ parentId: null, beforeId: 1 })
    expect(dropMove(items, 1, 2, 'after')).toEqual({ parentId: null, beforeId: 3 })
    expect(dropMove(items, 1, 4, 'after')).toEqual({ parentId: null, beforeId: null })
  })
  it('moves into, between and out of groups (N108)', () => {
    expect(dropMove(items, 31, 4, 'into')).toEqual({ parentId: 4, beforeId: null })
    expect(dropMove(items, 1, 32, 'before')).toEqual({ parentId: 3, beforeId: 32 })
    expect(dropMove(items, 31, 2, 'before')).toEqual({ parentId: null, beforeId: 2 })
  })
  it('does nothing where the item already is, on its own group, on itself or inside itself', () => {
    expect(dropMove(items, 1, 2, 'before')).toBeNull()
    expect(dropMove(items, 2, 1, 'after')).toBeNull()
    expect(dropMove(items, 31, 3, 'into')).toBeNull()
    expect(dropMove(items, 1, 1, 'after')).toBeNull()
    expect(dropMove(items, 3, 33, 'into')).toBeNull()
    expect(dropMove(items, 99, 1, 'before')).toBeNull()
  })
})

it('dropZone: the middle of a group is inside it', () => {
  expect([2, 20, 38].map((y) => dropZone(true, y, 40))).toEqual(['before', 'into', 'after'])
  expect([2, 20, 38].map((y) => dropZone(true, y, 40, true))).toEqual(['before', 'into', 'into'])
  expect([2, 19, 21].map((y) => dropZone(false, y, 40))).toEqual(['before', 'before', 'after'])
})

it('focusAfterRemove: the next item, the one before, then the group (N111)', () => {
  expect(focusAfterRemove(items, 1)).toBe(2)
  expect(focusAfterRemove(items, 4)).toBe(3)
  expect(focusAfterRemove([node(3, [node(31)])], 31)).toBe(3)
  expect(focusAfterRemove([node(1)], 1)).toBeNull()
})
