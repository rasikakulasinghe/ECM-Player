import { join, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isUnder, jobsReadUnder, type JobReads, mayRemoveCopy, isCopyPath } from './discCopies'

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

describe('mayRemoveCopy (CR-13)', () => {
  const copy = 'C:\\Temp\\disc\\1'
  const idle = { inProgress: new Set<string>(), keepRoots: [] as string[], isInUse: () => false }

  it('removes a copy nothing holds', () => {
    expect(mayRemoveCopy(copy, { ...idle, keepRoots: ['C:\\Temp\\disc\\2', 'D:\\'] })).toBe(true)
  })

  it('keeps one in the source list, or still being written', () => {
    expect(mayRemoveCopy(copy, { ...idle, keepRoots: [copy] })).toBe(false)
    expect(mayRemoveCopy(copy, { ...idle, inProgress: new Set([copy]) })).toBe(false)
  })

  it('keeps one a queued job reads', () => {
    const jobs = [{ status: 'queued', inFlight: false, paths: [`${copy}\\DICOM\\IM1`] }]
    expect(mayRemoveCopy(copy, { ...idle, isInUse: (folder) => jobsReadUnder(folder, jobs) })).toBe(false)
  })
})

describe('isCopyPath', () => {
  const folder = resolve('temp', 'ecm-player-dicom-disc')

  it('accepts a direct child of the copies folder', () => {
    expect(isCopyPath(folder, join(folder, '1700000000000'))).toBe(true)
  })

  it('refuses outside paths, the folder itself, nested and ".." paths, and non-strings', () => {
    for (const path of [
      resolve('temp', 'other', '1'),
      `${folder}-evil`,
      folder,
      join(folder, '1', 'DICOM'),
      `${folder}${sep}..`,
      `${folder}${sep}..${sep}other`,
      `${folder}${sep}1${sep}..`,
      `${folder}${sep}1${sep}..${sep}..${sep}other`,
      '',
      undefined,
      5
    ]) {
      expect(isCopyPath(folder, path), String(path)).toBe(false)
    }
  })
})

describe('isUnder (F32)', () => {
  it.runIf(process.platform === 'win32')('sees through mixed separators, letter case and ..', () => {
    expect(isUnder('C:\\Temp\\copy-1', 'c:/temp/COPY-1/DICOM/IM1')).toBe(true)
    expect(isUnder('C:\\Temp\\copy-1', 'C:\\Temp\\other\\..\\copy-1\\IM1')).toBe(true)
    expect(isUnder('C:\\Temp\\copy-1', 'C:\\Temp\\copy-1\\..\\copy-2\\IM1')).toBe(false)
    expect(isUnder('C:\\Temp\\copy-1', 'C:\\Temp\\copy-10\\IM1')).toBe(false)
  })
})
