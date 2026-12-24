import { describe, expect, it } from 'vitest'
import { createIdentityCheck, identityOf, WRONG_SERIES_MESSAGE } from './dicomIdentity'
import type { DicomIdentity } from '@shared/types'

const id = (seriesUid: string, patientId = '', patientName = ''): DicomIdentity => ({ seriesUid, patientId, patientName })
const accepts = (queued: DicomIdentity | undefined, ...files: DicomIdentity[]): boolean[] => {
  const check = createIdentityCheck(queued)
  return files.map((f) => check.accepts(f))
}

describe('createIdentityCheck (N35)', () => {
  it('refuses a file of another series or another patient', () => {
    expect(accepts(id('1.1', 'P1', 'DOE'), id('1.1', 'P1', 'DOE'), id('1.2', 'P1', 'DOE'), id('1.1', 'P2', 'DOE'), id('', 'P1', 'DOE'))).toEqual([true, false, false, false])
  })
  it('a blank patient ID passes when the UID matches, but two different ones never do', () => {
    expect(accepts(id('1.1', 'P1'), id('1.1'))).toEqual([true])
    expect(accepts(id('1.1'), id('1.1'), id('1.1', 'P1'), id('1.1', 'P2'))).toEqual([true, true, false])
  })
  it('without a queued UID the patient ID, else the name, must match', () => {
    expect(accepts(id('', 'P1', 'DOE'), id('9.9', 'P1', 'other'), id('9.9', 'P2', 'DOE'), id('9.9', '', 'DOE'))).toEqual([true, false, false])
    expect(accepts(id('', '', 'DOE  JANE'), id('9.9', '', 'Doe Jane'), id('9.9', '', 'ROE'))).toEqual([true, false])
  })
  it('a job saved without an identity takes the first file’s, and the rest must agree', () => {
    expect(accepts(undefined, id('1.1', 'P1'), id('1.1', 'P1'), id('1.2', 'P1'), id('1.1', 'P2'))).toEqual([true, true, false, false])
    expect(accepts(id(''), id('1.1', 'P1'), id('1.2', 'P1'))).toEqual([true, false])
  })
})

describe('identityOf', () => {
  it('reads the tags, blank where there are none', () => {
    const tags: Record<string, string> = { x0020000e: '1.1', x00100010: 'DOE^JANE^' }
    expect(identityOf({ string: (tag) => tags[tag] })).toEqual({ seriesUid: '1.1', patientId: '', patientName: 'DOE JANE' })
  })
  it('the message suggests checking the disc', () => {
    expect(WRONG_SERIES_MESSAGE).toMatch(/disc/)
  })
})
