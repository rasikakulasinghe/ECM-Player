import { describe, expect, it } from 'vitest'
import type { OtherFile, Recording } from '@shared/types'
import { assemblePatientTree, createMtimeCache } from './patientTree'

const rec = (id: number): Recording => ({ id }) as Recording

describe('assemblePatientTree (T18)', () => {
  it('puts recordings under their visit and visits under their patient, keeping each order', () => {
    const tree = assemblePatientTree(
      [
        { id: 'p2', name: 'Alpha' },
        { id: 'p1', name: 'Beta' }
      ],
      [
        { id: 10, patient_id: 'p1', folder_path: 'C:/a', raw_folder_name: 'a', date: '2026-01-01', source_folder: null, missing: null },
        { id: 11, patient_id: 'p1', folder_path: 'C:/b', raw_folder_name: 'b', date: '2026-02-01', source_folder: 'C:/', missing: null }
      ],
      [
        { assessmentId: 11, recording: rec(3) },
        { assessmentId: 10, recording: rec(1) },
        { assessmentId: 11, recording: rec(2) }
      ],
      new Map([['C:/b', [{ name: 'x.pdf' } as unknown as OtherFile]]]),
      new Set(['p1'])
    )
    expect(tree.map((p) => [p.id, p.bookmarked, p.assessments.map((a) => a.id)])).toEqual([
      ['p2', false, []],
      ['p1', true, [10, 11]]
    ])
    expect(tree[1].assessments[1].recordings.map((r) => r.id)).toEqual([3, 2])
    expect(tree[1].assessments[0].otherFiles).toEqual([])
    expect(tree[1].assessments[1].otherFiles).toHaveLength(1)
  })
})

describe('assemblePatientTree hiding a removed source (M3, M6)', () => {
  const visits = [
    { id: 1, patient_id: 'both', folder_path: 'A/1', raw_folder_name: '1', date: null, source_folder: 'A', missing: null },
    { id: 2, patient_id: 'both', folder_path: 'B/2', raw_folder_name: '2', date: null, source_folder: 'B', missing: null },
    { id: 3, patient_id: 'onlyB', folder_path: 'B/3', raw_folder_name: '3', date: null, source_folder: 'B', missing: null },
    { id: 4, patient_id: 'imported', folder_path: 'X/4', raw_folder_name: '4', date: null, source_folder: null, missing: null }
  ]
  const patients = ['both', 'onlyB', 'imported', 'novisits'].map((id) => ({ id, name: id }))

  it('leaves out the hidden visits, and a patient left with none, keeping untagged visits and visit-less patients', () => {
    const tree = assemblePatientTree(patients, visits, [], new Map(), new Set(), (row) => row.source_folder !== 'B')
    expect(tree.map((p) => [p.id, p.assessments.map((a) => a.id)])).toEqual([
      ['both', [1]],
      ['imported', [4]],
      ['novisits', []]
    ])
    expect(tree[0].assessments[0].sourceFolder).toBe('A')
  })
})

describe('createMtimeCache (T18)', () => {
  it('lists a folder again only when its modified time changes, and forgets one it cannot read', async () => {
    let mtime = 1
    let fail = false
    let lists = 0
    const read = createMtimeCache(
      async () => {
        if (fail) throw new Error('gone')
        return mtime
      },
      async () => {
        lists++
        return [lists]
      }
    )
    expect(await read('C:/v')).toEqual([1])
    expect(await read('C:/v')).toEqual([1])
    mtime = 2
    expect(await read('C:/v')).toEqual([2])
    fail = true
    expect(await read('C:/v')).toEqual([])
    fail = false
    expect(await read('C:/v')).toEqual([3])
    expect(lists).toBe(3)
  })
})

it('createMtimeCache does not keep a failed listing (N69)', async () => {
  let fail = true
  const read = createMtimeCache(async () => 1, async () => {
    if (fail) throw new Error('busy')
    return ['a.pdf']
  })
  expect(await read('C:/v')).toEqual([])
  fail = false
  expect(await read('C:/v')).toEqual(['a.pdf'])
})
