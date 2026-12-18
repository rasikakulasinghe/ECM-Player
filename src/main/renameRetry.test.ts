import { describe, expect, it } from 'vitest'
import { renameWithRetry } from './renameRetry'

const err = (code: string): Error => Object.assign(new Error(code), { code })

describe('renameWithRetry', () => {
  it('retries transient locks and then succeeds', async () => {
    let calls = 0
    const slept: number[] = []
    await renameWithRetry(
      'a',
      'b',
      () => {
        if (++calls < 3) throw err('EBUSY')
      },
      async (ms) => {
        slept.push(ms)
      }
    )
    expect(calls).toBe(3)
    expect(slept).toEqual([50, 100])
  })
  it('rethrows after the last try', async () => {
    let calls = 0
    await expect(
      renameWithRetry(
        'a',
        'b',
        () => {
          calls++
          throw err('EPERM')
        },
        async () => {},
        3
      )
    ).rejects.toThrow('EPERM')
    expect(calls).toBe(3)
  })
  it('does not retry other errors', async () => {
    let calls = 0
    await expect(
      renameWithRetry(
        'a',
        'b',
        () => {
          calls++
          throw err('ENOENT')
        },
        async () => {}
      )
    ).rejects.toThrow('ENOENT')
    expect(calls).toBe(1)
  })
})
