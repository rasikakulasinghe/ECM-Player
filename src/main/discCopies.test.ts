import { describe, expect, it } from 'vitest'
import { jobsReadUnder, type JobReads } from './discCopies'

const copy = 'C:\\Temp\\ecm-player-dicom-disc\\1700'
const inCopy = `${copy}\\DICOM\\IM0001`
const job = (status: string, paths: string[], inFlight = false): JobReads => ({ status, inFlight, paths })

describe('jobsReadUnder (A-40)', () => {
  it('a queued or running job reading under the copy keeps it', () => {
    expect(jobsReadUnder(copy, [job('queued', [inCopy])])).toBe(true)
    expect(jobsReadUnder(copy, [job('running', [inCopy])])).toBe(true)
  })

  it('a paused job whose run is still in flight keeps it', () => {
    expect(jobsReadUnder(copy, [job('paused', [inCopy], true)])).toBe(true)
  })

  it('idle paused, done, error and canceled jobs do not keep it', () => {
    for (const status of ['paused', 'done', 'error', 'canceled']) {
      expect(jobsReadUnder(copy, [job(status, [inCopy])])).toBe(false)
    }
  })

  it('a sibling folder sharing the prefix is not "under" it', () => {
    expect(jobsReadUnder(copy, [job('queued', ['C:\\Temp\\ecm-player-dicom-disc\\17001\\DICOM\\IM0001'])])).toBe(false)
    expect(jobsReadUnder(copy, [job('queued', [copy])])).toBe(false)
  })

  it('ignores case and a trailing separator on the folder', () => {
    expect(jobsReadUnder(`${copy.toUpperCase()}\\`, [job('running', [inCopy.toLowerCase()])])).toBe(true)
    expect(jobsReadUnder(`${copy}/`, [job('running', [inCopy])])).toBe(true)
  })

  it('no jobs, or jobs elsewhere, leave it free', () => {
    expect(jobsReadUnder(copy, [])).toBe(false)
    expect(jobsReadUnder(copy, [job('running', ['D:\\DICOM\\IM0001'])])).toBe(false)
  })
})
