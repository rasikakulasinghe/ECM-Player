import { describe, expect, it } from 'vitest'
import { rewritePathPrefix, wouldCreateCycle } from './playlistTree'

describe('wouldCreateCycle', () => {
  // 1 > 2 > 3, and 4 at the top
  const parents: Record<number, number | null> = { 1: null, 2: 1, 3: 2, 4: null }
  const parentOf = (id: number): number | null => parents[id] ?? null
  it('refuses a group moved into itself or a descendant', () => {
    expect(wouldCreateCycle(parentOf, 1, 1)).toBe(true)
    expect(wouldCreateCycle(parentOf, 1, 3)).toBe(true)
    expect(wouldCreateCycle(parentOf, 2, 3)).toBe(true)
  })
  it('allows other moves', () => {
    expect(wouldCreateCycle(parentOf, 3, 4)).toBe(false)
    expect(wouldCreateCycle(parentOf, 4, 1)).toBe(false)
  })
  it('treats an already looping chain as a cycle instead of hanging', () => {
    expect(wouldCreateCycle((id) => (id === 5 ? 6 : 5), 9, 5)).toBe(true)
  })
})

describe('rewritePathPrefix', () => {
  it('rewrites the root and anything inside it', () => {
    expect(rewritePathPrefix('E:\\Scans', 'E:\\Scans', 'F:\\Moved')).toBe('F:\\Moved')
    expect(rewritePathPrefix('E:\\Scans\\2026\\A', 'E:\\Scans', 'F:\\Moved')).toBe('F:\\Moved\\2026\\A')
  })
  it('ignores paths that only share a name prefix, or live elsewhere', () => {
    expect(rewritePathPrefix('E:\\Scans2\\A', 'E:\\Scans', 'F:\\Moved')).toBeNull()
    expect(rewritePathPrefix('D:\\Other', 'E:\\Scans', 'F:\\Moved')).toBeNull()
  })
})
