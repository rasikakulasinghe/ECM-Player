import { describe, expect, it, vi } from 'vitest'
import { checkWhileOpen, openIds } from './missingCheck'

it('counts both sides as open (NT29)', () => {
  expect(openIds({ id: 1 }, { id: 2 })).toEqual([1, 2])
  expect(openIds(null, { id: 2 })).toEqual([2])
  expect(openIds(null, null)).toEqual([])
})

describe('checkWhileOpen', () => {
  function setup(first: () => Promise<{ changed: boolean; n: number }>): { run: Promise<{ changed: boolean; n: number }>; check: ReturnType<typeof vi.fn>; unsubscribe: ReturnType<typeof vi.fn> } {
    let open = [1]
    let changed = (): void => undefined
    const unsubscribe = vi.fn()
    const check = vi.fn((_ids: number[]) => (check.mock.calls.length === 1 ? first() : Promise.resolve({ changed: false, n: 2 })))
    const run = checkWhileOpen({
      open: () => open,
      check,
      onOpenChanged: (cb) => {
        changed = cb
        return unsubscribe
      }
    })
    open = [1, 7]
    changed()
    return { run, check, unsubscribe }
  }
  it('asks again when a recording is opened meanwhile, and keeps that something changed (NT29)', async () => {
    const { run, check, unsubscribe } = setup(async () => ({ changed: true, n: 1 }))
    expect(await run).toEqual({ changed: true, n: 2 })
    expect(check.mock.calls).toEqual([[[1]], [[1, 7]]])
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
  it('ignores the failure of an overtaken request (N118)', async () => {
    expect(await setup(() => Promise.reject(new Error('x'))).run).toEqual({ changed: false, n: 2 })
  })
  it('fails when the newest request fails', async () => {
    await expect(checkWhileOpen({ open: () => [], check: () => Promise.reject(new Error('x')), onOpenChanged: () => () => undefined })).rejects.toThrow('x')
  })
})
