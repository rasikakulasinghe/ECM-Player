import { readdirSync, statSync, type Dirent } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { getDb } from './db'
import { classify } from './mediaTypes'
import { parseName } from './nameParse'
import { probeAndThumbnail } from './recordings'
import type { ScanResult } from '@shared/types'

// Folder and file names follow the convention parsed by `nameParse.ts`.
export { parseName }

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
      assessment_id = COALESCE(recordings.assessment_id, excluded.assessment_id),
      captured_at = COALESCE(excluded.captured_at, recordings.captured_at),
      fps = COALESCE(excluded.fps, recordings.fps),
      frame_count = COALESCE(excluded.frame_count, recordings.frame_count),
      duration = COALESCE(excluded.duration, recordings.duration),
      codec = COALESCE(excluded.codec, recordings.codec),
      thumb_path = COALESCE(excluded.thumb_path, recordings.thumb_path)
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
      // `images`, `Converted` and `_Imported` are the app's own folders, not stray ones.
      if (!['images', 'converted', '_imported'].includes(folderName.toLowerCase())) skipped.push(folderName)
      continue
    }

    const folderPath = join(rootFolder, folderName)

    // The visit folder itself, plus its `images` subfolder (where saved pictures can go, guide §5).
    const fileEntries: { dir: string; file: Dirent }[] = []
    for (const dir of [folderPath, join(folderPath, 'images')]) {
      try {
        for (const file of readdirSync(dir, { withFileTypes: true })) fileEntries.push({ dir, file })
      } catch {
        // No images folder (or an unreadable visit folder) -- nothing to add.
      }
    }

    // Probe every file first (async), then record the whole visit folder in one
    // transaction, so a crash mid-scan leaves each folder fully recorded or not at all.
    const probed: {
      filePath: string
      fileName: string
      kind: 'video' | 'image'
      capturedAt: string | null
      fps: number | null
      frameCount: number | null
      duration: number | null
      codec: string | null
      thumbPath: string | null
    }[] = []

    for (const { dir, file } of fileEntries) {
      if (!file.isFile()) continue

      const fileName = file.name
      const filePath = join(dir, fileName)
      const ext = extname(fileName)
      const stem = basename(fileName, ext)
      const kind = classify(ext)
      const fileParsed = parseName(stem)
      const capturedAt = fileParsed?.dateTime ?? fileParsed?.date ?? null

      if (kind === 'other') {
        // Metadata / sidecar file of an unknown format — tracked but not parsed yet.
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

      probed.push({ filePath, fileName, kind, capturedAt, fps, frameCount, duration, codec, thumbPath })
    }

    db.transaction(() => {
      if (!seenPatients.has(parsed.patientId)) {
        upsertPatient.run(parsed.patientId, parsed.name)
      }

      upsertAssessment.run(parsed.patientId, folderPath, folderName, parsed.date)
      const assessmentRow = getAssessmentId.get(folderPath) as { id: number }

      for (const r of probed) {
        upsertRecording.run(
          assessmentRow.id,
          r.filePath,
          r.fileName,
          r.kind,
          r.capturedAt,
          r.fps,
          r.frameCount,
          r.duration,
          r.codec,
          r.thumbPath
        )
      }
    })

    if (!seenPatients.has(parsed.patientId)) {
      seenPatients.add(parsed.patientId)
      patientCount++
    }
    assessmentCount++
    recordingCount += probed.length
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
