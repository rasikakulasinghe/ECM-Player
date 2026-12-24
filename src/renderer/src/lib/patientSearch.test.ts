import { describe, expect, it } from 'vitest'
import type { PatientTreeNode } from '@shared/types'
import { effectiveSourceFilter, filterPatients, folderLabel, searchOpened, searchTyped, unreadableSourcesMessage } from './patientSearch'

const visit = (id: number, patientId: string, rawFolderName: string, date: string | null, sourceFolder: string | null) => ({
  id,
  patientId,
  folderPath: `${sourceFolder ?? 'X:'}\\${rawFolderName}`,
  rawFolderName,
  date,
  sourceFolder,
  recordings: [],
  otherFiles: []
})

const patients: PatientTreeNode[] = [
  {
    id: '204817',
    name: 'ALVAREZ MARIA',
    bookmarked: false,
    assessments: [visit(1, '204817', '204817_26_ALVAREZ MARIA_20261209', '2026-12-09', 'D:\\Echo'), visit(2, '204817', '204817_26_ALVAREZ MARIA_20250101', '2025-01-01', 'E:\\Cath')]
  },
  { id: '2109', name: 'CHEN LI', bookmarked: false, assessments: [visit(3, '2109', '2109_26_CHEN LI_20260301 stress', '2026-03-01', 'E:\\Cath')] },
  { id: '77', name: 'IMPORTED PAT', bookmarked: false, assessments: [visit(4, '77', '77_1_IMPORTED PAT_20240505', '2024-05-05', null)] }
]

const ids = (list: PatientTreeNode[]): string[] => list.map((p) => p.id)

const asIs = (text: string): string => text

describe('filterPatients (M7)', () => {
  it('lists everyone for an empty query', () => {
    expect(ids(filterPatients(patients, '  ', null, asIs))).toEqual(['204817', '2109', '77'])
  })

  it('matches a name or an ID, ignoring case', () => {
    expect(ids(filterPatients(patients, 'chen', null, asIs))).toEqual(['2109'])
    expect(ids(filterPatients(patients, '2109', null, asIs))).toEqual(['2109'])
  })

  it('matches a visit date', () => {
    expect(ids(filterPatients(patients, '2026-12-09', null, asIs))).toEqual(['204817'])
    expect(ids(filterPatients(patients, '2024-05', null, asIs))).toEqual(['77'])
  })

  it('matches part of a visit folder name', () => {
    expect(ids(filterPatients(patients, 'stress', null, asIs))).toEqual(['2109'])
    expect(ids(filterPatients(patients, '20250101', null, asIs))).toEqual(['204817'])
  })

  it('matches the folder name as shown, so a hidden name does not find a patient', () => {
    const masked = patients.map((p) => ({ ...p, name: `Patient #${p.id}` }))
    const hideNames = (folderName: string): string => folderName.replace(/ALVAREZ MARIA|CHEN LI|IMPORTED PAT/g, 'Patient')
    expect(ids(filterPatients(masked, 'alvarez', null, hideNames))).toEqual([])
    expect(ids(filterPatients(masked, 'stress', null, hideNames))).toEqual(['2109'])
  })

  it('lists only the patient opened by id, also when others match the name (N119)', () => {
    const ann = [{ ...patients[0], id: '1', name: 'Ann' }, { ...patients[0], id: '12', name: 'Joanne' }, { ...patients[0], id: '3', name: 'Ann' }]
    expect(ids(filterPatients(ann, 'Ann', null, asIs))).toEqual(['1', '12', '3'])
    expect(ids(filterPatients(ann, 'Ann', null, asIs, '1'))).toEqual(['1'])
    expect(ids(filterPatients(ann, 'Ann', null, asIs, '9'))).toEqual(['1', '12', '3'])
    expect(searchOpened(ann[0])).toEqual({ query: 'Ann', onlyPatientId: '1', sourceFilter: null })
    expect(searchTyped('An')).toEqual({ query: 'An', onlyPatientId: null })
  })

  it('finds nothing for a query no patient matches', () => {
    expect(filterPatients(patients, 'zzz', null, asIs)).toEqual([])
  })
})

describe('filterPatients with a source (M8)', () => {
  it('keeps only the visits from that source, and only patients that have them', () => {
    const fromCath = filterPatients(patients, '', 'E:\\Cath', asIs)
    expect(ids(fromCath)).toEqual(['204817', '2109'])
    expect(fromCath[0].assessments.map((a) => a.id)).toEqual([2])
  })

  it('applies the query to what the source leaves', () => {
    expect(ids(filterPatients(patients, '2026-12-09', 'E:\\Cath', asIs))).toEqual([])
    expect(ids(filterPatients(patients, 'alvarez', 'E:\\Cath', asIs))).toEqual(['204817'])
  })

  it('does not change the tree it was given', () => {
    filterPatients(patients, '', 'E:\\Cath', asIs)
    expect(patients[0].assessments).toHaveLength(2)
  })
})

describe('effectiveSourceFilter (M8)', () => {
  it('is off with fewer than two sources or when the chosen source is gone', () => {
    expect(effectiveSourceFilter('A', ['A'])).toBeNull()
    expect(effectiveSourceFilter('C', ['A', 'B'])).toBeNull()
    expect(effectiveSourceFilter(null, ['A', 'B'])).toBeNull()
    expect(effectiveSourceFilter('B', ['A', 'B'])).toBe('B')
  })
})

describe('folderLabel', () => {
  it('is the last part of the path', () => {
    expect(folderLabel('D:\\Echo\\2026\\')).toBe('2026')
    expect(folderLabel('D:\\')).toBe('D:')
    expect(folderLabel('/data/echo')).toBe('echo')
  })
})

describe('unreadableSourcesMessage (M5)', () => {
  it('names the sources that could not be read', () => {
    expect(unreadableSourcesMessage(['F:\\USB'])).toBe('Could not read the source folder "F:\\USB" (is the drive plugged in?).')
    expect(unreadableSourcesMessage(['F:\\A', 'G:\\B'])).toContain('"F:\\A", "G:\\B"')
  })
})
