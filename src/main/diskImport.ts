import { getDb, getSetting } from './db'
import { readSourceFolders } from './sourceFolders'
import { importFilesCore, type ImportedRow } from './importVisits'
import { classify } from './mediaTypes'
import { getRecordingById, probeAndThumbnail } from './recordings'
import type { Recording } from '@shared/types'

export { UNASSIGNED_PATIENT_ID, type ImportedRow } from './importVisits'

/**
 * Guide §11 "Files that are not in the app yet": the picked files join the
 * library -- staying where they are on disk -- and are returned so the caller
 * can add them to a playlist. A file already known to the app is reused; if it
 * was only known through a linked folder (no visit), it's attached to its
 * folder's visit so it appears under a patient (not for compare's `borrow`). DICOM files can't be played
 * directly, so they're reported with a pointer to the Converter. The rules
 * live in `importFilesCore` (Electron-free, tested).
 */
export async function importFilesIntoLibrary(
  paths: readonly string[],
  borrow = false
): Promise<{ recordings: Recording[]; skipped: string[]; added: ImportedRow[] }> {
  const { recordingIds, skipped, added } = await importFilesCore(getDb(), paths, { probe: probeAndThumbnail, classify, sources: readSourceFolders(getSetting), borrow })
  const recordings = recordingIds.map((id) => getRecordingById(id)).filter((r): r is Recording => r !== null)
  return { recordings, skipped, added }
}
