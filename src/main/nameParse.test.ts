import { describe, expect, it } from 'vitest'
import { isRealDate, parseName } from './nameParse'

describe('parseName', () => {
  it('parses a visit folder and a recording file name', () => {
    expect(parseName('05074_26_YUHAS SULAKSHANA_20260817')).toMatchObject({ patientId: '05074', name: 'YUHAS SULAKSHANA', date: '2026-08-17', dateTime: null })
    expect(parseName('05996_26_BONAKA_20261031120551887')).toMatchObject({ date: '2026-10-31', dateTime: '2026-10-31T12:05:51.887' })
  })
  it('rejects impossible dates and times', () => {
    expect(parseName('1_2_X_20261399')).toBeNull()
    expect(parseName('1_2_X_20260230')).toBeNull()
    expect(parseName('1_2_X_20260000')).toBeNull()
    expect(parseName('1_2_X_20260101256000000')).toBeNull()
  })
  it('accepts a leap day only in leap years', () => {
    expect(parseName('1_2_X_20240229')).not.toBeNull()
    expect(parseName('1_2_X_20230229')).toBeNull()
  })
})

describe('isRealDate', () => {
  it('checks month and day ranges', () => {
    expect(isRealDate(2026, 12, 31)).toBe(true)
    expect(isRealDate(2026, 4, 31)).toBe(false)
    expect(isRealDate(2026, 13, 1)).toBe(false)
  })
})
