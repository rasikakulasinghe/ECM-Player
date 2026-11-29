import { describe, expect, it } from 'vitest'
import type { PlaylistItemNode } from './types'
import { pruneExcluded } from './exportContents'

const node = (id: number, kind: PlaylistItemNode['kind'], children: PlaylistItemNode[] = []): PlaylistItemNode =>
  ({ id, kind, position: id, recording: null, name: `n${id}`, folderPath: null, linkedAt: null, missing: false, children }) as PlaylistItemNode

describe('pruneExcluded', () => {
  const tree = [node(1, 'recording'), node(2, 'group', [node(3, 'recording'), node(4, 'recording')]), node(5, 'linked_folder', [node(6, 'recording')])]

  it('keeps everything when nothing is excluded', () => {
    expect(pruneExcluded(tree, new Set())).toEqual(tree)
  })

  it('drops an unticked file, and a whole unticked group or folder', () => {
    const ids = (items: PlaylistItemNode[]): number[] => items.flatMap((i) => [i.id, ...ids(i.children)])
    expect(ids(pruneExcluded(tree, new Set([3])))).toEqual([1, 2, 4, 5, 6])
    expect(ids(pruneExcluded(tree, new Set([2, 5])))).toEqual([1])
  })

  it('prunes at any depth', () => {
    const deep = [node(10, 'group', [node(11, 'group', [node(12, 'recording'), node(13, 'recording')])])]
    const ids = (items: PlaylistItemNode[]): number[] => items.flatMap((i) => [i.id, ...ids(i.children)])
    expect(ids(pruneExcluded(deep, new Set([12])))).toEqual([10, 11, 13])
    expect(ids(pruneExcluded(deep, new Set([11])))).toEqual([10])
  })
})
