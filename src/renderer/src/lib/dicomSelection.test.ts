import { describe, expect, it } from 'vitest'
import { discSeriesToCopy, groupByPatient, patientKey, patientTitle, toSourceItems } from './dicomSelection'
import type { DicomSeriesSummary } from '@shared/types'

const series = (seriesUid: string, patientId: string, patientName: string, over: Partial<DicomSeriesSummary> = {}): DicomSeriesSummary => ({
  seriesUid,
  seriesDescription: 'LV',
  patientId,
  patientName,
  studyDate: null,
  instanceCount: 1,
  ...over
})

const disc = series('d', 'MRN1', 'DOE JANE', { rootPath: 'D:\\' })
const loose = series('l', '', 'ROE RICHARD', { dicomFiles: ['a', 'b'] })
const all = [disc, loose]

describe('patient grouping', () => {
  it('keeps apart patients sharing an ID, or without one', () => {
    const list = [series('1', 'ANON', 'A'), series('2', 'ANON', 'B'), series('3', '', 'C'), series('4', '', 'D'), series('5', '', '')]
    expect(groupByPatient(list)).toHaveLength(5)
    expect(patientTitle(list, patientKey(list[4]), true)).toBe('Unknown patient')
  })
  it('numbers patients instead of naming them when names are hidden', () => {
    expect(all.map((s) => patientTitle(all, patientKey(s), true))).toEqual(['Patient 1', 'Patient 2'])
    expect(patientTitle(all, patientKey(loose), false)).toBe('ROE RICHARD')
  })
})

describe('toSourceItems', () => {
  it('carries what each kind of series needs to be read again', () => {
    const [a, b] = toSourceItems(all, new Set(['d', 'l']), false)
    expect(a).toMatchObject({ key: 'd', dicomRoot: 'D:\\', dicomFiles: undefined, isDicom: true })
    expect(b).toMatchObject({ key: 'l', dicomFiles: ['a', 'b'], label: 'ROE RICHARD — LV' })
  })
  it('puts no name or ID in the label when names are hidden', () => {
    const labels = toSourceItems(all, new Set(['d', 'l']), true).map((i) => i.label)
    expect(labels).toEqual(['Patient 1 — LV', 'Patient 2 — LV'])
  })
  it('adds only ticked series', () => {
    expect(toSourceItems(all, new Set(['l']), false).map((i) => i.key)).toEqual(['l'])
  })
})

describe('discSeriesToCopy', () => {
  it('never asks the disc copy for a loose series', () => {
    expect(discSeriesToCopy(all, new Set(['d', 'l']))).toEqual([disc])
    expect(discSeriesToCopy(all, new Set(['l']))).toEqual([])
  })
})
