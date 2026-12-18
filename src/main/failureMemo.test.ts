import { describe, expect, it } from 'vitest'
import { createFailureMemo } from './failureMemo'

describe('createFailureMemo', () => {
  it('remembers a failure until the ttl passes', () => {
    let t = 0
    const memo = createFailureMemo(1000, () => t)
    expect(memo.has('a')).toBe(false)
    memo.add('a')
    t = 999
    expect(memo.has('a')).toBe(true)
    t = 1000
    expect(memo.has('a')).toBe(false)
  })
  it('sweeps expired entries as new ones arrive, so it never grows without bound (F18)', () => {
    let t = 0
    const memo = createFailureMemo(1000, () => t)
    for (let i = 0; i < 64; i++) memo.add(`old${i}`)
    t = 5000
    for (let i = 0; i < 10; i++) memo.add(`new${i}`)
    expect(memo.size()).toBe(10)
    expect(memo.has('new3')).toBe(true)
  })
})
