import { describe, expect, it } from 'vitest'
import { exportSize } from './exportSize'

const MB = 1024 * 1024

describe('exportSize', () => {
  it('uses the measured size (plus 5% headroom) once preflight has it', () => {
    expect(exportSize({ measuredBytes: 200 * MB, totalBytes: 100 * MB, tickedFileCount: 1, totalFiles: 2, anyExcluded: true })).toEqual({
      neededBytes: Math.ceil(200 * MB * 1.05),
      footerBytes: 200 * MB,
      upTo: false
    })
  })

  it('falls back to the estimate, scaled by the share still ticked, while unmeasured', () => {
    expect(exportSize({ measuredBytes: null, totalBytes: 100 * MB, tickedFileCount: 1, totalFiles: 4, anyExcluded: true })).toEqual({
      neededBytes: Math.ceil(25 * MB * 1.05),
      footerBytes: 100 * MB,
      upTo: true
    })
    expect(exportSize({ measuredBytes: null, totalBytes: 100 * MB, tickedFileCount: 4, totalFiles: 4, anyExcluded: false })).toEqual({
      neededBytes: Math.ceil(100 * MB * 1.05),
      footerBytes: 100 * MB,
      upTo: false
    })
  })
})
