import { describe, expect, it } from 'vitest'
import { idsToLookUp, lookUpRecordings, withAnswers } from './bookmarkLookup'
import type { PatientTreeNode, Recording } from '@shared/types'

const tree = [{ assessments: [{ recordings: [{ id: 1 }] }] }] as unknown as PatientTreeNode[]

describe('idsToLookUp', () => {
  it('asks only for recordings outside the tree that were not asked for yet, each once', () => {
    expect(idsToLookUp([1, 2, 2, 3], tree, new Set([3]))).toEqual([2])
  })
})

describe('lookUpRecordings', () => {
  it('remembers a recording that is gone, and forgets a request that failed', async () => {
    const found = { id: 5 } as Recording
    const lookedUp = new Set<number>()
    const get = async (id: number): Promise<Recording | null> => {
      if (id === 7) throw new Error('busy')
      return id === 5 ? found : null
    }
    expect([...(await lookUpRecordings([5, 6, 7], lookedUp, get))]).toEqual([[5, found], [6, null]])
    expect([...lookedUp]).toEqual([5, 6])
  })
})

it('withAnswers takes down one that is gone, and changes nothing for the same answers (N123)', () => {
  const known = new Map([[5, { id: 5, fileName: 'a' } as Recording]])
  expect(withAnswers(known, new Map([[5, { id: 5, fileName: 'a' } as Recording], [6, null]]))).toBe(known)
  expect([...withAnswers(known, new Map([[5, null]]))]).toEqual([])
  expect(withAnswers(known, new Map([[5, { id: 5, fileName: 'b' } as Recording]])).get(5)?.fileName).toBe('b')
})
