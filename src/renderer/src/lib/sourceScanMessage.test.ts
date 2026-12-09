import { describe, expect, it } from 'vitest'
import { sourceScanMessage } from './sourceScanMessage'
import type { ConverterSourceItem, ConverterSourceScan, DicomSeriesSummary } from '@shared/types'

const scan = (over: Partial<ConverterSourceScan> = {}): ConverterSourceScan => ({
  media: [],
  series: [],
  discRoot: null,
  dicomErrors: [],
  skipped: 0,
  truncated: false,
  ...over
})
const video = { label: 'DOE_JANE.mp4' } as ConverterSourceItem

describe('sourceScanMessage', () => {
  it('says when nothing usable was found', () => {
    expect(sourceScanMessage(scan())).toBe('No videos, pictures or DICOM found.')
  })
  it('counts added and skipped files without naming them', () => {
    expect(sourceScanMessage(scan({ media: [video], skipped: 2 }))).toBe("Added 1 file. Skipped 2 files that couldn't be used.")
  })
  it('says when the list is incomplete', () => {
    expect(sourceScanMessage(scan({ media: [video, video], truncated: true }))).toContain('The list is incomplete')
  })
  it('stays quiet when only the series picker has something to show', () => {
    expect(sourceScanMessage(scan({ series: [{} as DicomSeriesSummary] }))).toBeNull()
  })
})
