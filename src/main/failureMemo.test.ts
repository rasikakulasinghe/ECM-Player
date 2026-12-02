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
})
