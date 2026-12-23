import { describe, expect, it } from 'vitest'
import { mergeSourceScans, NO_SOURCES_MESSAGE } from './scanSources'
import type { ScanResult } from '@shared/types'

const result = (n: number, skipped: string[] = []): ScanResult => ({ patients: n, assessments: n, recordings: n * 2, skipped, unreadableSources: [] })

describe('mergeSourceScans (M5)', () => {
  it('scans every source exactly once, one at a time, in order', async () => {
    const order: string[] = []
    let running = 0
    const merged = await mergeSourceScans(['A', 'B'], async (source) => {
      running++
      expect(running).toBe(1)
      order.push(source)
      await Promise.resolve()
      running--
      return result(source === 'A' ? 1 : 2, [`${source}/x`])
    })
    expect(order).toEqual(['A', 'B'])
    expect(merged).toEqual({ patients: 3, assessments: 3, recordings: 6, skipped: ['A/x', 'B/x'], unreadableSources: [] })
  })

  it('reports an unreadable source and still scans the others', async () => {
    const merged = await mergeSourceScans(['A', 'B'], async (source) => {
      if (source === 'B') throw new Error('Could not read the source folder "B": ENOENT')
      return result(1)
    })
    expect(merged.patients).toBe(1)
    expect(merged.skipped).toEqual(['Could not read the source folder "B": ENOENT'])
    expect(merged.unreadableSources).toEqual(['B'])
  })

  it('throws only when there is no source', async () => {
    await expect(mergeSourceScans([], async () => result(0))).rejects.toThrow(NO_SOURCES_MESSAGE)
    await expect(mergeSourceScans(['A'], async () => Promise.reject(new Error('x')))).resolves.toMatchObject({ unreadableSources: ['A'] })
  })
})
