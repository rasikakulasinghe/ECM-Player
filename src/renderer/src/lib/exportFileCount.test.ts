import { describe, expect, it } from 'vitest'
import type { PlaylistItemNode, Recording } from '@shared/types'
import { exportFileCount, formatBytes } from './exportFileCount'

const rec = (id: number): Recording => ({ id }) as Recording
function item(id: number, recordingId: number | null, children: PlaylistItemNode[] = []): PlaylistItemNode {
  return {
    id,
    kind: recordingId === null ? 'group' : 'recording',
    recording: recordingId === null ? null : rec(recordingId),
    children,
    position: id
  } as unknown as PlaylistItemNode
}

describe('exportFileCount (F80, T33)', () => {
  it('counts a file shared by two playlists once in each', () => {
    const trees = { 1: [item(10, 5)], 2: [item(20, 5)] }
    expect(exportFileCount([{ id: 1, itemCount: 1 }, { id: 2, itemCount: 1 }], trees, new Set())).toEqual({ count: 2, anyExcluded: false, complete: true })
  })
  it('counts a file twice in one playlist once', () => {
    expect(exportFileCount([{ id: 1, itemCount: 2 }], { 1: [item(10, 5), item(11, 5)] }, new Set()).count).toBe(1)
  })
  it('leaves out files missing from this computer (N116)', () => {
    expect(exportFileCount([{ id: 1, itemCount: 2 }], { 1: [item(10, 5), item(11, 6)] }, new Set(), new Set([6]))).toEqual({ count: 1, anyExcluded: false, complete: true })
  })
  it('drops unticked items and a group with its contents', () => {
    const trees = { 1: [item(10, 5), item(11, null, [item(12, 6), item(13, 7)])] }
    expect(exportFileCount([{ id: 1, itemCount: 3 }], trees, new Set([11]))).toEqual({ count: 1, anyExcluded: true, complete: true })
  })
  it('ignores unticked ids from playlists that are not ticked', () => {
    expect(exportFileCount([{ id: 1, itemCount: 1 }], { 1: [item(10, 5)], 2: [item(20, 6)] }, new Set([20]))).toEqual({ count: 1, anyExcluded: false, complete: true })
  })
  it('counts a playlist whose contents is not loaded by its item count', () => {
    expect(exportFileCount([{ id: 1, itemCount: 4 }], {}, new Set())).toEqual({ count: 4, anyExcluded: false, complete: false })
  })
})

describe('formatBytes', () => {
  it('has a GB tier', () => {
    expect(formatBytes(500)).toBe('1 KB')
    expect(formatBytes(1024 * 1024 - 1)).toBe('1 MB')
    expect(formatBytes(1024 * 1024 * 1024 - 1)).toBe('1.0 GB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5 MB')
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.5 GB')
  })
})
