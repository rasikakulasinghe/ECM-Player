import { describe, expect, it, vi } from 'vitest'
import { createLatch } from './syncLatch'

describe('createLatch', () => {
  it('delivers the latest value to a late subscriber, then each later one, until unsubscribed', () => {
    const latch = createLatch<number>()
    latch.push(1)
    latch.push(2)
    const seen: number[] = []
    const off = latch.subscribe((v) => seen.push(v))
    latch.push(3)
    off()
    latch.push(4)
    expect(seen).toEqual([2, 3])
  })
  it('sends nothing before the first value', () => {
    const seen: number[] = []
    createLatch<number>().subscribe((v) => seen.push(v))
    expect(seen).toEqual([])
  })

  it('one throwing subscriber does not stop the others (F47)', () => {
    const latch = createLatch<number>()
    const seen: number[] = []
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    latch.subscribe(() => {
      throw new Error('boom')
    })
    latch.subscribe((v) => seen.push(v))
    latch.push(1)
    expect(seen).toEqual([1])
    quiet.mockRestore()
  })
})
