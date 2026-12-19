import { describe, expect, it } from 'vitest'
import { annotatedSaveOutcome, saveResult } from './saveOutcome'

describe('saveResult (T17)', () => {
  it('adds saved-elsewhere once for a fallback output, and the new row id', () => {
    const elsewhere = new Set(['C:/fallback/a.png'])
    expect(saveResult('C:/fallback/a.png', [], elsewhere, 4)).toEqual({ path: 'C:/fallback/a.png', warnings: ['saved-elsewhere'], recordingId: 4 })
    expect(saveResult('C:/fallback/a.png', [], elsewhere)).toEqual({ path: 'C:/fallback/a.png' })
  })
  it('keeps other warnings and leaves out an absent row id', () => {
    expect(saveResult('C:/v/a.png', ['not-in-library'], new Set())).toEqual({ path: 'C:/v/a.png', warnings: ['not-in-library'] })
  })
})

describe('annotatedSaveOutcome (T16)', () => {
  it('is clean when everything was recorded', () => {
    expect(annotatedSaveOutcome({ inLibrary: true, baseWritten: true, annotationCreated: true })).toEqual({ warnings: [], dropBase: false })
  })
  it('not in the library: not re-editable either, and the base goes', () => {
    expect(annotatedSaveOutcome({ inLibrary: false, baseWritten: true, annotationCreated: false })).toEqual({ warnings: ['not-in-library', 'not-re-editable'], dropBase: true })
  })
  it('no annotation row: the written base goes', () => {
    expect(annotatedSaveOutcome({ inLibrary: true, baseWritten: true, annotationCreated: false })).toEqual({ warnings: ['not-re-editable'], dropBase: true })
  })
  it('no base written: nothing to drop', () => {
    expect(annotatedSaveOutcome({ inLibrary: true, baseWritten: false, annotationCreated: false })).toEqual({ warnings: ['not-re-editable'], dropBase: false })
  })
})
