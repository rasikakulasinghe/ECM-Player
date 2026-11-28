import { readdirSync, statSync, type Dirent } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { getDb } from './db'
import { classify } from './mediaTypes'
import { probeAndThumbnail } from './recordings'
import type { ScanResult } from '@shared/types'

// Real naming convention confirmed by the user:
//   folder: 05074_26_YUHAS SULAKSHANA_20260817        -> id_code_NAME_YYYYMMDD
//   file:   05996_26_BONAKA_20261031120551887         -> id_code_NAME_YYYYMMDDHHMMSSfff
const NAME_PATTERN = /^(\d+)_(\d+)_(.+?)_(\d{8}(?:\d{9})?)$/

// Frame captures saved by the Video Player's "Save frame as PNG" tool
// (`<stem>_f<frame>.png`, see `src/main/ipc/library.ts`'s `library:saveCapture`
// handler), its annotated variant (`<stem>_f<frame>_annotated.png`, from
// `library:saveAnnotatedFrame`), or the Compare mode combined-pane save
// (`<stem>_f<frame>_compare.png`, from `library:saveCompareFrame`) must never
// be re-ingested as clinical recordings on a rescan.
const CAPTURE_FILE_PATTERN = /_f\d+(_annotated|_compare)?$/i

interface ParsedName {
  patientId: string
  code: string
  name: string
  date: string | null // ISO date
  dateTime: string | null // ISO datetime, when the trailing group had a time component
}

function parseName(stem: string): ParsedName | null {
  const match = NAME_PATTERN.exec(stem)
  if (!match) return null

  const [, patientId, code, name, trailing] = match
  const year = trailing.slice(0, 4)
  const month = trailing.slice(4, 6)
  const day = trailing.slice(6, 8)
  const isoDate = `${year}-${month}-${day}`

  let dateTime: string | null = null
  if (trailing.length === 17) {
    const hh = trailing.slice(8, 10)
    const mm = trailing.slice(10, 12)
    const ss = trailing.slice(12, 14)
    const ms = trailing.slice(14, 17)
    dateTime = `${isoDate}T${hh}:${mm}:${ss}.${ms}`
  }

  return { patientId, code, name: name.trim(), date: isoDate, dateTime }
}

export async function scanLibrary(rootFolder: string): Promise<ScanResult> {
  const db = getDb()
  const skipped: string[] = []
  let patientCount = 0
  let assessmentCount = 0
  let recordingCount = 0

  const upsertPatient = db.prepare(
    'INSERT INTO patients (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name'
  )
  const upsertAssessment = db.prepare(`
    INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(folder_path) DO UPDATE SET
      patient_id = excluded.patient_id,
      raw_folder_name = excluded.raw_folder_name,
      date = excluded.date
  `)
  const getAssessmentId = db.prepare('SELECT id FROM assessments WHERE folder_path = ?')
  const upsertRecording = db.prepare(`
    INSERT INTO recordings (
      assessment_id, file_path, file_name, kind, captured_at, fps, frame_count, duration, codec, thumb_path
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(file_path) DO UPDATE SET
      captured_at = excluded.captured_at,
      fps = excluded.fps,
      frame_count = excluded.frame_count,
      duration = excluded.duration,
      codec = excluded.codec,
      thumb_path = excluded.thumb_path
  `)

  let entries: Dirent[]
  try {
    entries = readdirSync(rootFolder, { withFileTypes: true })
  } catch (err) {
    throw new Error(`Could not read root folder "${rootFolder}": ${(err as Error).message}`)
  }

  const seenPatients = new Set<string>()

  for (const entry of entries) {
    if (!entry.isDirectory()) continue

    const folderName = entry.name
    const parsed = parseName(folderName)
    if (!parsed) {
      skipped.push(folderName)
      continue
    }

    const folderPath = join(rootFolder, folderName)

    if (!seenPatients.has(parsed.patientId)) {
      upsertPatient.run(parsed.patientId, parsed.name)
      seenPatients.add(parsed.patientId)
      patientCount++
    }

    upsertAssessment.run(parsed.patientId, folderPath, folderName, parsed.date)
    const assessmentRow = getAssessmentId.get(folderPath) as { id: number }
    assessmentCount++

    let files: Dirent[]
    try {
      files = readdirSync(folderPath, { withFileTypes: true })
    } catch {
      continue
    }

    for (const file of files) {
      if (!file.isFile()) continue

      const fileName = file.name
      const filePath = join(folderPath, fileName)
      const ext = extname(fileName)
      const stem = basename(fileName, ext)
      const kind = classify(ext)
      const fileParsed = parseName(stem)
      const capturedAt = fileParsed?.dateTime ?? fileParsed?.date ?? null

      if (kind === 'other') {
        // Metadata / sidecar file of an unknown format — tracked but not parsed yet.
        continue
      }

      if (ext.toLowerCase() === '.png' && CAPTURE_FILE_PATTERN.test(stem)) {
        // A PNG saved by the stage's frame-capture tool, not a clinical recording.
        skipped.push(`${filePath} (skipped: looks like a saved frame capture, not a clinical recording)`)
        continue
      }

      let fps: number | null = null
      let frameCount: number | null = null
      let duration: number | null = null
      let codec: string | null = null
      let thumbPath: string | null = null

      // probeAndThumbnail swallows thumbnail failures internally and only ever
      // throws from a failed probe, so this catch (and its "probe failed"
      // message) is accurate for both kinds -- a thumbnail-only failure on a
      // video file no longer gets mislabeled as a probe failure here.
      try {
        const result = await probeAndThumbnail(filePath, kind)
        fps = result.fps
        frameCount = result.frameCount
        duration = result.duration
        codec = result.codec
        thumbPath = result.thumbPath
      } catch (err) {
        skipped.push(`${filePath} (probe failed: ${(err as Error).message})`)
      }

      upsertRecording.run(
        assessmentRow.id,
        filePath,
        fileName,
        kind,
        capturedAt,
        fps,
        frameCount,
        duration,
        codec,
        thumbPath
      )
      recordingCount++
    }
  }

  return { patients: patientCount, assessments: assessmentCount, recordings: recordingCount, skipped }
}

export function statOrNull(path: string): ReturnType<typeof statSync> | null {
  try {
    return statSync(path)
  } catch {
    return null
  }
}
