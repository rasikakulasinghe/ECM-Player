import { ipcMain } from 'electron'
import { readdirSync, existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { getDb, getSetting } from '../db'
import { scanLibrary } from '../scan'
import { classify } from '../mediaTypes'
import { getRecordingById, insertCaptureRecording, toRecording, type RecordingRow } from '../recordings'
import type { OtherFile, PatientTreeNode, ScanResult, StudyType } from '@shared/types'

const MAX_UNIQUE_SUFFIX_ATTEMPTS = 1000

// Paths handed out by `uniqueOutputPath` but not yet written+released --
// shared by all three capture handlers below so two near-simultaneous
// captures (e.g. main stage + compare pane) can't both pick the same "free"
// path before either has written it: the existsSync scan and the eventual
// writeFile aren't atomic on their own, this in-process reservation is.
const reservedOutputPaths = new Set<string>()

/**
 * Reserves `<dir>/<stem><suffix><ext>` if free, otherwise the next free
 * `<dir>/<stem><suffix> (N)<ext>` -- shared by the three capture handlers
 * below so a second capture of the same (recordingId, frame) never
 * overwrites the first. The caller must release the returned path (via
 * `releaseOutputPath`) once the write finishes, succeeds or fails.
 */
function uniqueOutputPath(dir: string, stem: string, suffix: string, ext: string): string {
  const base = join(dir, `${stem}${suffix}${ext}`)
  if (!existsSync(base) && !reservedOutputPaths.has(base)) {
    reservedOutputPaths.add(base)
    return base
  }
  for (let n = 2; n <= MAX_UNIQUE_SUFFIX_ATTEMPTS; n++) {
    const candidate = join(dir, `${stem}${suffix} (${n})${ext}`)
    if (!existsSync(candidate) && !reservedOutputPaths.has(candidate)) {
      reservedOutputPaths.add(candidate)
      return candidate
    }
  }
  throw new Error(`Could not find a free filename for "${stem}${suffix}${ext}" after ${MAX_UNIQUE_SUFFIX_ATTEMPTS} attempts.`)
}

function releaseOutputPath(path: string): void {
  reservedOutputPaths.delete(path)
}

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
      const outPath = uniqueOutputPath(dir, stem, `_f${frame}`, '.png')
      try {
        await writeFile(outPath, Buffer.from(pngData))
        try {
          await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))
        } catch {
          // The capture itself saved fine -- a library-link failure shouldn't fail the save.
        }
        return { path: outPath }
      } finally {
        releaseOutputPath(outPath)
      }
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
      const outPath = uniqueOutputPath(dir, stem, `_f${frame}_annotated`, '.png')
      try {
        await writeFile(outPath, Buffer.from(pngData))
        try {
          await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))
        } catch {
          // The capture itself saved fine -- a library-link failure shouldn't fail the save.
        }
        return { path: outPath }
      } finally {
        releaseOutputPath(outPath)
      }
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
      const outPath = uniqueOutputPath(dir, stem, `_f${frame}_compare`, '.png')
      try {
        await writeFile(outPath, Buffer.from(pngData))
        try {
          await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))
        } catch {
          // The capture itself saved fine -- a library-link failure shouldn't fail the save.
        }
        return { path: outPath }
      } finally {
        releaseOutputPath(outPath)
      }
    }
  )
}
