import { describe, expect, it } from 'vitest'
import { maxConcurrentJobs } from './converterSchedule'

describe('maxConcurrentJobs (AD-11)', () => {
  it('runs exactly 1 job while the projector is open', () => {
    expect(maxConcurrentJobs(16, true)).toBe(1)
  })

  it('runs min(2, floor(cpus / 2)) with the projector closed, never below 1', () => {
    expect(maxConcurrentJobs(0, false)).toBe(1)
    expect(maxConcurrentJobs(1, false)).toBe(1)
    expect(maxConcurrentJobs(2, false)).toBe(1)
    expect(maxConcurrentJobs(3, false)).toBe(1)
    expect(maxConcurrentJobs(4, false)).toBe(2)
    expect(maxConcurrentJobs(32, false)).toBe(2)
  })
})
