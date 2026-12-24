import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPersistRetry } from './persistRetry'

describe('createPersistRetry (N3)', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  function setup(): { state: { dirty: boolean; diskFull: boolean; flushes: number }; reports: boolean[]; retry: ReturnType<typeof createPersistRetry> } {
    const state = { dirty: false, diskFull: true, flushes: 0 }
    const reports: boolean[] = []
    const retry = createPersistRetry(
      {
        isDirty: () => state.dirty,
        flush: () => {
          state.flushes++
          if (state.diskFull) throw new Error('disk full')
          state.dirty = false
        },
        onFailingChange: (failing) => reports.push(failing)
      },
      1000
    )
    return { state, reports, retry }
  }

  it('retries until the save works, reporting the failure once and the recovery once', () => {
    const { state, reports, retry } = setup()
    state.dirty = true
    retry.failed()
    retry.failed()
    expect(reports).toEqual([true])
    vi.advanceTimersByTime(3000)
    expect(state.flushes).toBe(3)
    expect(retry.isFailing()).toBe(true)
    state.diskFull = false
    vi.advanceTimersByTime(1000)
    expect(reports).toEqual([true, false])
    expect(retry.isFailing()).toBe(false)
    vi.advanceTimersByTime(10_000)
    expect(state.flushes).toBe(4)
  })

  it('a later write that reached the disk ends the episode without another save', () => {
    const { state, reports, retry } = setup()
    state.dirty = true
    retry.failed()
    state.dirty = false
    vi.advanceTimersByTime(1000)
    expect(state.flushes).toBe(0)
    expect(reports).toEqual([true, false])
  })
})
