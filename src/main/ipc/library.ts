import { ipcMain } from 'electron'
import { readdirSync, existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { getDb, getSetting } from '../db'
import { scanLibrary } from '../scan'
import { classify } from '../mediaTypes'
import { getRecordingById, toRecording, type RecordingRow } from '../recordings'
import type { OtherFile, PatientTreeNode, ScanResult, StudyType } from '@shared/types'

function otherFilesIn(folderPath: string): OtherFile[] {
  if (!existsSync(folderPath)) return []
  const out: OtherFile[] = []
  for (const entry of readdirSync(folderPath, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const ext = extname(entry.name)
    if (classify(ext) !== 'other') continue
    out.push({ fileName: entry.name, filePath: join(folderPath, entry.name) })
  }
  return out
}

export function registerLibraryHandlers(): void {
  ipcMain.handle('library:scan', async (): Promise<ScanResult> => {
    const root = getSetting('root_folder')
    if (!root) {
      throw new Error('No root folder set. Open Settings and choose your data folder first.')
    }
    return scanLibrary(root)
  })

  ipcMain.handle('library:getPatientTree', (): PatientTreeNode[] => {
    const db = getDb()
    const patients = db.prepare('SELECT id, name FROM patients ORDER BY name').all() as {
      id: string
      name: string
    }[]
    const assessmentStmt = db.prepare(
      'SELECT id, patient_id, folder_path, raw_folder_name, date FROM assessments WHERE patient_id = ? ORDER BY date'
    )
    const recordingStmt = db.prepare(
      'SELECT * FROM recordings WHERE assessment_id = ? ORDER BY captured_at'
    )
    const bookmarkStmt = db.prepare(
      "SELECT 1 FROM marks WHERE kind = 'patient' AND ref_id = ? LIMIT 1"
    )

    return patients.map((patient) => {
      const assessments = (
        assessmentStmt.all(patient.id) as {
          id: number
          patient_id: string
          folder_path: string
          raw_folder_name: string
          date: string | null
        }[]
      ).map((assessment) => ({
        id: assessment.id,
        patientId: assessment.patient_id,
        folderPath: assessment.folder_path,
        rawFolderName: assessment.raw_folder_name,
        date: assessment.date,
        recordings: (recordingStmt.all(assessment.id) as RecordingRow[]).map(toRecording),
        otherFiles: otherFilesIn(assessment.folder_path)
      }))

      return {
        id: patient.id,
        name: patient.name,
        assessments,
        bookmarked: !!bookmarkStmt.get(patient.id)
      }
    })
  })

  ipcMain.handle(
    'library:setStudyType',
    (_event, recordingId: number, studyType: StudyType): void => {
      getDb().prepare('UPDATE recordings SET study_type = ? WHERE id = ?').run(studyType, recordingId)
    }
  )

  ipcMain.handle('library:getRecording', (_event, recordingId: number) => getRecordingById(recordingId))

  ipcMain.handle(
    'library:saveCapture',
    async (_event, recordingId: number, frame: number, pngData: ArrayBuffer): Promise<{ path: string }> => {
      const recording = getRecordingById(recordingId)
      if (!recording) {
        throw new Error('Recording not found.')
      }
      const dir = dirname(recording.filePath)
      const ext = extname(recording.filePath)
      const stem = basename(recording.filePath, ext)
      const outPath = join(dir, `${stem}_f${frame}.png`)
      await writeFile(outPath, Buffer.from(pngData))
      return { path: outPath }
    }
  )

  ipcMain.handle(
    'library:saveAnnotatedFrame',
    async (_event, recordingId: number, frame: number, pngData: ArrayBuffer): Promise<{ path: string }> => {
      const recording = getRecordingById(recordingId)
      if (!recording) {
        throw new Error('Recording not found.')
      }
      const dir = dirname(recording.filePath)
      const ext = extname(recording.filePath)
      const stem = basename(recording.filePath, ext)
      const outPath = join(dir, `${stem}_f${frame}_annotated.png`)
      await writeFile(outPath, Buffer.from(pngData))
      return { path: outPath }
    }
  )

  ipcMain.handle(
    'library:saveCompareFrame',
    async (_event, recordingId: number, frame: number, pngData: ArrayBuffer): Promise<{ path: string }> => {
      const recording = getRecordingById(recordingId)
      if (!recording) {
        throw new Error('Recording not found.')
      }
      const dir = dirname(recording.filePath)
      const ext = extname(recording.filePath)
      const stem = basename(recording.filePath, ext)
      const outPath = join(dir, `${stem}_f${frame}_compare.png`)
      await writeFile(outPath, Buffer.from(pngData))
      return { path: outPath }
    }
  )
}
