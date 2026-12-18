import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDebouncedSaver } from './debouncedSaver'

describe('createDebouncedSaver (T35)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('saves the last text once after the pause', () => {
    const saved: string[] = []
    const s = createDebouncedSaver<number>(500)
    s.schedule(1, () => saved.push('a'))
    vi.advanceTimersByTime(300)
    s.schedule(1, () => saved.push('ab'))
    vi.advanceTimersByTime(499)
    expect(saved).toEqual([])
    vi.advanceTimersByTime(1)
    expect(saved).toEqual(['ab'])
    vi.advanceTimersByTime(1000)
    expect(saved).toEqual(['ab'])
  })
  it('flush saves now and the timer does not save again', () => {
    const save = vi.fn()
    const s = createDebouncedSaver<number>(500)
    s.schedule(1, save)
    s.flush(1)
    s.flush(1)
    vi.advanceTimersByTime(1000)
    expect(save).toHaveBeenCalledTimes(1)
  })
  it('cancel (delete) drops the pending save', () => {
    const save = vi.fn()
    const s = createDebouncedSaver<number>(500)
    s.schedule(1, save)
    s.cancel(1)
    vi.advanceTimersByTime(1000)
    s.flushAll()
    expect(save).not.toHaveBeenCalled()
  })
  it('flushAll saves every key once', () => {
    const a = vi.fn()
    const b = vi.fn()
    const s = createDebouncedSaver<number>(500)
    s.schedule(1, a)
    s.schedule(2, b)
    s.flushAll()
    vi.advanceTimersByTime(1000)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
  })
})
