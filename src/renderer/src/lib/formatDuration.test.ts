import { describe, expect, it } from 'vitest'
import { formatDuration } from './formatDuration'
import { formatTime } from './playerChrome'

describe('formatDuration', () => {
  it('carries a rounded-up second into the minutes (CR-39)', () => {
    expect(formatDuration(119.6)).toBe('2:00')
    expect(formatDuration(59.4)).toBe('0:59')
    expect(formatDuration(61)).toBe('1:01')
  })

  it('reads zero for anything that is not a positive number', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(-3)).toBe('0:00')
    expect(formatDuration(Number.NaN)).toBe('0:00')
  })

  it('is matched by the mm:ss.cc form', () => {
    expect(formatTime(59.999)).toBe('01:00.00')
  })
})
