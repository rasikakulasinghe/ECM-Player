import { describe, expect, it } from 'vitest'
import { writeAll } from './writeAll'

describe('writeAll', () => {
  it('carries on after a short write', () => {
    const calls: [number, number][] = []
    writeAll((offset, length) => {
      calls.push([offset, length])
      return Math.min(4, length)
    }, 100, 10)
    expect(calls).toEqual([
      [100, 10],
      [104, 6],
      [108, 2]
    ])
  })
  it('fails rather than looping when nothing can be written', () => {
    expect(() => writeAll(() => 0, 0, 4)).toThrow('disk full')
  })
})
