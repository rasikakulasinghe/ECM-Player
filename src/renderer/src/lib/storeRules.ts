// Pure rules behind store.ts actions (T21, T22, F50), so they can be tested without the store.
import type { AppSettings, MissingAsk, PatientTreeNode, Recording, StudyType } from '@shared/types'
import { maskPatientNames, maskText, type NamedPatient } from '@shared/patientMask'

/** The patient tree as displayed: names masked while Hide patient names is on. */
export function displayedPatients(raw: PatientTreeNode[], hideNames: boolean): PatientTreeNode[] {
  return hideNames ? maskPatientNames(raw) : raw
}

/** Any other text as displayed: file names, notes, playlist names, every toast and error. */
export function displayedText(text: string, hideNames: boolean, names: readonly NamedPatient[]): string {
  return hideNames ? maskText(text, names) : text
}

/** A search text after Hide patient names may have changed: emptied, as it can hold a name shown until now (N73). */
export function queryAfterHideChange(query: string, wasHiding: boolean, hiding: boolean): string {
  return wasHiding === hiding ? query : ''
}

/**
 * The names to hide while a new patient tree is still being read (N76): the new ones at once, and the
 * known ones too, since the screen may still show a patient deleted meanwhile. The same array when
 * nothing is new.
 */
export function namesWhileLoading(known: NamedPatient[], read: readonly NamedPatient[]): NamedPatient[] {
  const have = new Set(known.map((p) => JSON.stringify([p.id, p.name])))
  const added = read.filter((p) => !have.has(JSON.stringify([p.id, p.name])))
  return added.length > 0 ? [...known, ...added] : known
}

/**
 * Reads the names, then the tree (N76). `onNames` runs before the tree is asked for, so names in playlists,
 * notes and messages are hidden even when the tree can't be read.
 */
export async function readLibrary(
  api: { getPatientNames: () => Promise<NamedPatient[]>; getPatientTree: () => Promise<PatientTreeNode[]> },
  onNames: (names: NamedPatient[]) => void
): Promise<{ patientNames: NamedPatient[]; rawPatients: PatientTreeNode[] }> {
  const patientNames = await api.getPatientNames()
  onNames(patientNames)
  return { patientNames, rawPatients: await api.getPatientTree() }
}

/**
 * The missing-files question to show after a check, if any. Without the patients' names it could not hide
 * them, so nothing new is asked after a failed library read; the next check asks.
 */
export function missingQuestion(ask: MissingAsk, libraryReadFailed: boolean, current: MissingAsk | null): MissingAsk | null {
  if (libraryReadFailed) return current
  return ask.recordings.length + ask.patients.length > 0 ? ask : null
}

/** What that question lists, as displayed. */
export function missingLabels(ask: MissingAsk | null, mask: (text: string) => string): Record<'recordings' | 'patients', { id: number | string; label: string }[]> {
  return {
    recordings: (ask?.recordings ?? []).map((r) => ({ id: r.id, label: mask(r.fileName) })),
    patients: (ask?.patients ?? []).map((p) => ({ id: p.id, label: mask(p.name) }))
  }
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
