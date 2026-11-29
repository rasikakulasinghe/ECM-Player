import { describe, expect, it } from 'vitest'
import { maskPatientNames, maskText, maskedPatientName, segmentHasName } from './patientMask'

const patients = [
  { id: '1042', name: 'Jane Doe' },
  { id: '77', name: 'Smith, Alan' },
  { id: '5', name: 'Ann' },
  { id: '9', name: 'José Peña' }
]

describe('segmentHasName', () => {
  it('matches the full name in either order, ignoring case, spacing and punctuation', () => {
    expect(segmentHasName('JANE_DOE 2024-03', 'Jane Doe')).toBe(true)
    expect(segmentHasName('Doe Jane echo', 'Jane Doe')).toBe(true)
    expect(segmentHasName('Alan Smith', 'Smith, Alan')).toBe(true)
  })

  it('matches a distinctive word on its own (surname-only folders) as a whole word', () => {
    expect(segmentHasName('SMITH_2024', 'Smith, Alan')).toBe(true)
    expect(segmentHasName('Smithson', 'Smith, Alan')).toBe(false)
  })

  it('matches a one-word name only as a whole word', () => {
    expect(segmentHasName('Ann 2024', 'Ann')).toBe(true)
    expect(segmentHasName('Annotations', 'Ann')).toBe(false)
  })

  it('folds accents', () => {
    expect(segmentHasName('Jose Pena echo', 'José Peña')).toBe(true)
  })

  it('leaves ordinary folder names alone', () => {
    expect(segmentHasName('echo', 'Jane Doe')).toBe(false)
    expect(segmentHasName('images', 'Jane Doe')).toBe(false)
    expect(segmentHasName('anything', '')).toBe(false)
  })
})

describe('maskText', () => {
  it('replaces only the name, keeping separators, dates and extensions', () => {
    expect(maskText('D:\\Patients\\Jane Doe 2024\\echo\\Jane_Doe_clip_f12.png', patients)).toBe(
      'D:\\Patients\\Patient #1042 2024\\echo\\Patient #1042_clip_f12.png'
    )
    expect(maskText('/data/Alan_Smith/images', patients)).toBe('/data/Patient #77/images')
  })

  it('handles UNC paths and leaves non-matching text alone', () => {
    expect(maskText('\\\\server\\share\\Jane Doe', patients)).toBe('\\\\server\\share\\Patient #1042')
    expect(maskText('D:\\Teaching\\echo', patients)).toBe('D:\\Teaching\\echo')
    expect(maskText('D:\\Jane Doe', [])).toBe('D:\\Jane Doe')
  })

  it('masks accented names, falling back to the whole segment if offsets differ', () => {
    expect(maskText('José Peña echo', patients)).not.toContain('Jos')
  })
})

describe('maskPatientNames', () => {
  it('replaces names with Patient #<id> and keeps everything else', () => {
    const tree = [{ id: '1042', name: 'Jane Doe', assessments: ['x'] }]
    expect(maskPatientNames(tree)).toEqual([{ id: '1042', name: maskedPatientName('1042'), assessments: ['x'] }])
    expect(tree[0].name).toBe('Jane Doe')
  })
})
