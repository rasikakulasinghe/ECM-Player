import { maskText, maskedPatientName, type NamedPatient } from '@shared/patientMask'
import type { ProjectorHeader } from '@shared/types'
import type { Db } from './dbWrap'

/** The projector's header text for a recording: its patient (null for a file of no patient) and file name. */
export function projectorHeader(fileName: string, patientId: string | null, patients: readonly NamedPatient[], hideNames: boolean): ProjectorHeader {
  const patient = patients.find((p) => p.id === patientId)
  return {
    patientLabel: patient ? (hideNames ? maskedPatientName(patient.id) : patient.name) : null,
    fileName: hideNames ? maskText(fileName, patients) : fileName
  }
}

/**
 * The header of a library recording, or null when there is none. Anything but an explicit `false` hides
 * names, and so does the stored Hide patient names setting whatever the renderer sent (D4).
 */
export function headerForRecording(db: Db, recordingId: number, hideNames: unknown): ProjectorHeader | null {
  const recording = db.prepare('SELECT file_name, assessment_id FROM recordings WHERE id = ?').get(recordingId) as
    | { file_name: string; assessment_id: number | null }
    | undefined
  if (!recording) return null
  const patients = db.prepare('SELECT id, name FROM patients').all() as NamedPatient[]
  const visit = db.prepare('SELECT patient_id FROM assessments WHERE id = ?').get(recording.assessment_id) as { patient_id: string } | undefined
  const stored = db.prepare("SELECT value FROM settings WHERE key = 'hide_patient_names'").get() as { value: string } | undefined
  return projectorHeader(recording.file_name, visit?.patient_id ?? null, patients, hideNames !== false || stored?.value === '1')
}
