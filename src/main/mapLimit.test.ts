import { describe, expect, it } from 'vitest'
import { mapLimit } from './mapLimit'

describe('mapLimit', () => {
  it('keeps order and never runs more than the limit', async () => {
    let running = 0
    let peak = 0
    const out = await mapLimit([5, 1, 3, 2, 4], 2, async (n) => {
      peak = Math.max(peak, ++running)
      await new Promise((resolve) => setTimeout(resolve, n))
      running--
      return n * 10
    })
    expect(out).toEqual([50, 10, 30, 20, 40])
    expect(peak).toBe(2)
  })

  it('handles an empty list', async () => {
    expect(await mapLimit([], 4, async (n) => n)).toEqual([])
  })
})
