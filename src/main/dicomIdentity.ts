import type { DataSet } from 'dicom-parser'
import { personName, textOf } from './dicomText'
import type { DicomIdentity } from '@shared/types'

// Whether a DICOM file belongs to the series a job was queued for (N35): discs often use the same file
// names, so a path that opens says nothing about whose pictures are in it. Electron-free.

/** Shown when a file isn't the queued series'. No name or ID: they are patient data. */
export const WRONG_SERIES_MESSAGE = "A file here belongs to another series or patient, so nothing was converted. Check that the right disc or folder is there, then retry."

/** What a file (or a DICOMDIR record) says about its series and patient. */
export function identityOf(ds: Pick<DataSet, 'string'> & Partial<Pick<DataSet, 'elements' | 'byteArray'>>): DicomIdentity {
  return {
    seriesUid: (ds.string('x0020000e') ?? '').trim(),
    patientId: (textOf(ds, 'x00100020') ?? '').trim(),
    patientName: personName(ds) ?? ''
  }
}

const sameName = (a: string, b: string): boolean => {
  const plain = (name: string): string => name.replace(/\s+/g, ' ').toLowerCase()
  return plain(a) === plain(b)
}

function matches(expected: DicomIdentity, found: DicomIdentity): boolean {
  if (expected.seriesUid) {
    if (found.seriesUid !== expected.seriesUid) return false
    // A blank patient ID says nothing against the file: the UID already names the series.
    return !expected.patientId || !found.patientId || found.patientId === expected.patientId
  }
  if (expected.patientId) return found.patientId === expected.patientId
  return sameName(found.patientName, expected.patientName)
}

export interface IdentityCheck {
  /** Whether a file may be part of the series; call it for each file. */
  accepts: (found: DicomIdentity) => boolean
  /** What the series is known to be so far. */
  known: () => DicomIdentity | undefined
}

/**
 * Checks a series' files one after another against `queued`. A job saved without an identity, or whose
 * source gave none, takes it from the first file, so the files must at least agree with each other.
 */
export function createIdentityCheck(queued: DicomIdentity | undefined): IdentityCheck {
  let known = queued && (queued.seriesUid || queued.patientId || queued.patientName) ? queued : undefined
  return {
    accepts: (found) => {
      if (!known) {
        known = found
        return true
      }
      if (!matches(known, found)) return false
      // Two files that name different patients must not both pass a blank one.
      if (!known.patientId && found.patientId) known = { ...known, patientId: found.patientId }
      return true
    },
    known: () => known
  }
}
