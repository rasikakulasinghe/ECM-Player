// Pure rules behind store.ts actions (T21, T22, F50), so they can be tested without the store.
import type { AppSettings, PatientTreeNode, Recording, StudyType } from '@shared/types'
import { maskPatientNames } from '@shared/patientMask'

/** The patient tree as displayed: names masked while Hide patient names is on. */
export function displayedPatients(raw: PatientTreeNode[], hideNames: boolean): PatientTreeNode[] {
  return hideNames ? maskPatientNames(raw) : raw
}

/** `recording` with its new study type when it is the one that was changed (N132); else the same object. */
export function withStudyType<T extends Pick<Recording, 'id' | 'studyType'> | null>(recording: T, id: number, studyType: StudyType): T {
  return recording && recording.id === id ? { ...recording, studyType } : recording
}

/** Shorter than this, a saved position isn't worth a "Continue where you left off?" prompt. */
export const RESUME_MIN_SECONDS = 3

/** The recording and position to offer on start-up, or null (turned off, nothing saved, under 3 s). */
export function resumeOffer(
  settings: Pick<AppSettings, 'rememberPosition' | 'lastRecordingId' | 'lastPositionSeconds'>
): { recordingId: number; positionSeconds: number } | null {
  if (!settings.rememberPosition) return null
  const { lastRecordingId, lastPositionSeconds } = settings
  if (!lastRecordingId || typeof lastPositionSeconds !== 'number' || !Number.isFinite(lastPositionSeconds)) return null
  if (lastPositionSeconds < RESUME_MIN_SECONDS) return null
  return { recordingId: lastRecordingId, positionSeconds: lastPositionSeconds }
}

/** The seek Continue makes: none for a picture, which has no time line. */
export function resumeSeekFor(recording: Pick<Recording, 'id' | 'kind'>, seconds: number): { recordingId: number; seconds: number } | null {
  return recording.kind === 'image' ? null : { recordingId: recording.id, seconds }
}

/**
 * Guide §12: opening another recording stops Play all -- but not Play all's own steps, nor Swap
 * (compare is open, so Play all has already stopped), nor opening the recording already on screen.
 */
export function selectionStopsPlayAll(s: { playAllStep: boolean; swapping: boolean; currentId: number | null; nextId: number }): boolean {
  if (s.playAllStep || s.swapping) return false
  return s.currentId !== s.nextId
}
