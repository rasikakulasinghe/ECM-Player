import { describe, expect, it, vi } from 'vitest'
import { discSeriesToCopy, groupByPatient, itemsForSelection, missingFromCopy, patientKey, patientTitle, toSourceItems } from './dicomSelection'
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
  it('reads disc series from the copy, falling back to the disc, and leaves loose series alone (CR-13)', () => {
    const [a, b] = toSourceItems(all, new Set(['d', 'l']), false, 'C:\\copy')
    expect(a).toMatchObject({ dicomRoot: 'C:\\copy', dicomFallbackRoot: 'D:\\' })
    expect(b).toMatchObject({ dicomFiles: ['a', 'b'] })
    expect(b.dicomRoot).toBeUndefined()
    expect(b.dicomFallbackRoot).toBeUndefined()
  })
  it('always carries a masked label, for when names are hidden after adding', () => {
    const named = series('n', 'MRN9', 'DOE JANE', { seriesDescription: 'Jane Doe LV' })
    const [item] = toSourceItems([named], new Set(['n']), false)
    expect(item.label).toBe('DOE JANE — Jane Doe LV')
    expect(item.maskedLabel).toBe('Patient 1 — Patient 1 LV')
  })
  it('keeps the name out of the label, description included, when names are hidden', () => {
    const named = series('n', 'MRN9', 'DOE JANE', { seriesDescription: 'Jane Doe LV' })
    expect(toSourceItems([named], new Set(['n']), true)[0].label).toBe('Patient 1 — Patient 1 LV')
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

describe('missingFromCopy', () => {
  it('counts series the copy lacks, or holds only in part', () => {
    const two = { ...disc, instanceCount: 2 }
    expect(missingFromCopy([two], [two])).toBe(0)
    expect(missingFromCopy([two], [{ ...two, instanceCount: 1 }])).toBe(1)
    expect(missingFromCopy([two], [])).toBe(1)
  })
  it('takes the largest count of a series UID listed more than once', () => {
    const two = { ...disc, instanceCount: 2 }
    const one = { ...disc, instanceCount: 1 }
    expect(missingFromCopy([two, one], [two, one])).toBe(0)
  })
})

describe('itemsForSelection (CR-13)', () => {
  const api = (copied: DicomSeriesSummary[]) => ({
    copyDiscToTemp: vi.fn(async () => 'C:\\temp\\copy'),
    readDicomDir: vi.fn(async (root: string) => ({ series: root === 'D:\\' ? [disc] : copied, errors: [] }))
  })
  const choice = { series: all, selected: new Set(['d', 'l']), hideNames: false, copyFrom: 'D:\\', keepRoots: ['C:\\temp\\old'] }

  it('builds the disc series from the path the copy returned', async () => {
    const a = api([disc])
    const onCopying = vi.fn()
    const items = await itemsForSelection(a, { ...choice, onCopying })
    expect(a.copyDiscToTemp).toHaveBeenCalledWith('D:\\', ['C:\\temp\\old'])
    expect(a.readDicomDir.mock.calls).toEqual([['C:\\temp\\copy']])
    expect(onCopying).toHaveBeenCalled()
    expect(items[0]).toMatchObject({ dicomRoot: 'C:\\temp\\copy', dicomFallbackRoot: 'D:\\' })
  })

  it('reads the disc again when the copy is incomplete, so the series point back at it', async () => {
    const a = api([])
    await expect(itemsForSelection(a, choice)).rejects.toThrow("1 of the ticked series didn't copy completely")
    expect(a.readDicomDir.mock.calls).toEqual([['C:\\temp\\copy'], ['D:\\']])
  })

  it('reads the disc again when the copy cannot be read', async () => {
    const a = api([disc])
    a.readDicomDir.mockRejectedValueOnce(new Error('unreadable'))
    await expect(itemsForSelection(a, choice)).rejects.toThrow('unreadable')
    expect(a.readDicomDir).toHaveBeenLastCalledWith('D:\\')
  })

  it('copies nothing when not asked to, or when no ticked series is on the disc', async () => {
    const a = api([disc])
    const direct = await itemsForSelection(a, { ...choice, copyFrom: null })
    expect(direct[0]).toMatchObject({ dicomRoot: 'D:\\' })
    await itemsForSelection(a, { ...choice, selected: new Set(['l']) })
    expect(a.copyDiscToTemp).not.toHaveBeenCalled()
  })
})
