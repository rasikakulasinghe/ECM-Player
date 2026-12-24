import { describe, expect, it } from 'vitest'
import { exportSize } from './exportSize'

const MB = 1024 * 1024

describe('exportSize', () => {
  it('uses the measured size (plus 5% headroom) once preflight has it', () => {
    expect(exportSize({ measuredBytes: 200 * MB, totalBytes: 100 * MB, anyExcluded: true })).toEqual({
      neededBytes: Math.ceil(200 * MB * 1.05),
      footerBytes: 200 * MB,
      upTo: false
    })
  })

  it('falls back to the whole estimate while unmeasured, never less (F60)', () => {
    expect(exportSize({ measuredBytes: null, totalBytes: 100 * MB, anyExcluded: true })).toEqual({
      neededBytes: Math.ceil(100 * MB * 1.05),
      footerBytes: 100 * MB,
      upTo: true
    })
    expect(exportSize({ measuredBytes: null, totalBytes: 100 * MB, anyExcluded: false })).toEqual({
      neededBytes: Math.ceil(100 * MB * 1.05),
      footerBytes: 100 * MB,
      upTo: false
    })
  })
})

it("counts the drawings' original pictures (N53)", () => {
  expect(exportSize({ measuredBytes: 100, drawingBytes: 100, totalBytes: 1, anyExcluded: false })).toEqual({ neededBytes: 210, footerBytes: 200, upTo: false })
})
