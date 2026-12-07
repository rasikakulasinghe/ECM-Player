import { describe, expect, it, vi } from 'vitest'
import { idsToLookUp, lookUpRecordings } from './bookmarkLookup'
import type { Mark, PatientTreeNode, Recording } from '@shared/types'

const mark = (kind: 'patient' | 'file', refId: string): Mark => ({ id: Number(refId), kind, refId, note: '', createdAt: '' })
const tree = [{ assessments: [{ recordings: [{ id: 1 }] }] }] as unknown as PatientTreeNode[]
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('idsToLookUp', () => {
  it('asks only for file bookmarks outside the tree that were not asked for yet, each once', () => {
    const marks = [mark('file', '1'), mark('file', '2'), mark('file', '2'), mark('file', '3'), mark('patient', '4')]
    expect(idsToLookUp(marks, tree, new Set(['3']))).toEqual(['2'])
  })
})

describe('lookUpRecordings', () => {
  it('remembers a recording that is gone, and forgets a request that failed', async () => {
    const found = { id: 5 } as Recording
    const lookedUp = new Set<string>()
    const onFound = vi.fn()
    const get = async (id: number): Promise<Recording | null> => {
      if (id === 7) throw new Error('busy')
      return id === 5 ? found : null
    }
    lookUpRecordings(['5', '6', '7'], lookedUp, get, onFound)
    await settle()
    expect([...lookedUp]).toEqual(['5', '6'])
    expect(onFound.mock.calls).toEqual([['5', found]])
  })
})
