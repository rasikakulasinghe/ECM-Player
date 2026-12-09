import { describe, expect, it } from 'vitest'
import { renameWithRetry } from './renameRetry'

const err = (code: string): Error => Object.assign(new Error(code), { code })

describe('renameWithRetry', () => {
  it('retries transient locks and then succeeds', () => {
    let calls = 0
    const slept: number[] = []
    renameWithRetry('a', 'b', () => { if (++calls < 3) throw err('EBUSY') }, (ms) => slept.push(ms))
    expect(calls).toBe(3)
    expect(slept).toEqual([50, 100])
  })
  it('rethrows after the last try', () => {
    let calls = 0
    expect(() => renameWithRetry('a', 'b', () => { calls++; throw err('EPERM') }, () => {}, 3)).toThrow('EPERM')
    expect(calls).toBe(3)
  })
  it('does not retry other errors', () => {
    let calls = 0
    expect(() => renameWithRetry('a', 'b', () => { calls++; throw err('ENOENT') }, () => {})).toThrow('ENOENT')
    expect(calls).toBe(1)
  })
})
