import { describe, expect, it } from 'vitest'
import { isRealDate, parseFolderDate, parseName, parsePatientFolder } from './nameParse'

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

describe('parsePatientFolder', () => {
  it('reads dated folder names as parseName does', () => {
    expect(parsePatientFolder('1_26_NAME_20261201')).toEqual(parseName('1_26_NAME_20261201'))
  })
  it('accepts a dateless id_code_NAME folder', () => {
    expect(parsePatientFolder('05074_26_JANE DOE')).toEqual({ patientId: '05074', code: '26', name: 'JANE DOE', date: null, dateTime: null })
  })
  it('rejects bad dates, letterless names and other folders', () => {
    for (const name of ['1_26_NAME_20261399', '1_26_NAME_202612011', '1_26_20261201', '1_26_123', '02-12-2026', 'images', 'echo_1_2']) {
      expect(parsePatientFolder(name)).toBeNull()
    }
  })
})

describe('parseFolderDate', () => {
  it('reads a DD-MM-YYYY folder name', () => {
    expect(parseFolderDate('02-12-2026')).toBe('2026-12-02')
  })
  it('rejects other shapes and impossible dates', () => {
    for (const name of ['02-12-202', '2026-12-02', '31-02-2026', '02-13-2026', '02-12-2026 copy']) expect(parseFolderDate(name)).toBeNull()
  })
})
