import { describe, expect, it } from 'vitest'
import type { ConverterJobStatus } from '@shared/types'
import { retainRecentFinishedJobs } from './converterRetention'

const job = (id: string, status: ConverterJobStatus): { id: string; status: ConverterJobStatus } => ({ id, status })

describe('retainRecentFinishedJobs', () => {
  it('returns the queue unchanged when finished jobs are within the limit', () => {
    const q = [job('a', 'done'), job('b', 'queued'), job('c', 'skipped')]
    expect(retainRecentFinishedJobs(q, 2)).toBe(q)
  })

  it('drops only the oldest done/skipped/canceled jobs beyond the limit', () => {
    const q = [job('d1', 'done'), job('s1', 'skipped'), job('r', 'running'), job('c1', 'canceled'), job('d2', 'done')]
    expect(retainRecentFinishedJobs(q, 2).map((j) => j.id)).toEqual(['r', 'c1', 'd2'])
  })

  it('never prunes error jobs, however many finished jobs there are', () => {
    const q = [job('e1', 'error'), ...Array.from({ length: 60 }, (_, i) => job(`d${i}`, 'done')), job('e2', 'error')]
    const kept = retainRecentFinishedJobs(q)
    expect(kept.filter((j) => j.status === 'error').map((j) => j.id)).toEqual(['e1', 'e2'])
    expect(kept.filter((j) => j.status === 'done')).toHaveLength(50)
    expect(kept.find((j) => j.id === 'd0')).toBeUndefined()
    expect(kept.find((j) => j.id === 'd59')).toBeDefined()
  })

  it('never prunes queued or running jobs', () => {
    const q = [job('q', 'queued'), job('d1', 'done'), job('d2', 'done'), job('r', 'running')]
    expect(retainRecentFinishedJobs(q, 0).map((j) => j.id)).toEqual(['q', 'r'])
  })
})
