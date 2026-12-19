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
        { id: 10, patient_id: 'p1', folder_path: 'C:/a', raw_folder_name: 'a', date: '2026-01-01' },
        { id: 11, patient_id: 'p1', folder_path: 'C:/b', raw_folder_name: 'b', date: '2026-02-01' }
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
