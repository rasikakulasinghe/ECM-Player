import { existsSync, type Dirent } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, extname, join, relative } from 'node:path'
import { getDb } from './db'
import { classify } from './mediaTypes'
import { parseName } from './nameParse'
import { findPatientFolders, visitDate, type PatientFolderSearch } from './patientFolders'
import { thumbCachePath } from './ffmpeg'
import { getRecordingByPath, probeAndThumbnail } from './recordings'
import { unchangedSinceScanned } from './scanSkip'
import type { ScanResult } from '@shared/types'

// Folder and file names follow the convention parsed by `nameParse.ts`.
export async function scanLibrary(rootFolder: string): Promise<ScanResult> {
  const db = getDb()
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
      date = COALESCE(excluded.date, assessments.date)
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

  let found: PatientFolderSearch
  try {
    found = await findPatientFolders(rootFolder, (path) => readdir(path, { withFileTypes: true }))
  } catch (err) {
    throw new Error(`Could not read root folder "${rootFolder}": ${(err as Error).message}`)
  }

  const { skipped } = found
  const seenPatients = new Set<string>()

  for (const folder of found.folders) {
    const { path: folderPath, folderName, parsed } = folder

    // The visit folder itself, plus its `images` subfolder (where saved pictures can go, guide §5).
    const fileEntries: { dir: string; file: Dirent }[] = []
    for (const dir of [folderPath, join(folderPath, 'images')]) {
      try {
        for (const file of await readdir(dir, { withFileTypes: true })) fileEntries.push({ dir, file })
      } catch (err) {
        // No images folder is normal; anything else (e.g. no permission) is reported.
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') skipped.push(`${relative(rootFolder, dir)} (could not read: ${(err as Error).message})`)
      }
    }

    // Probe every new or changed file first (async), then record the whole visit folder in one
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

      // A row stored under another letter case is the same file: keep its path, so it isn't added twice (CR-50).
      const known = getRecordingByPath(filePath)
      const storedPath = known?.filePath ?? filePath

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
        // Unchanged files are not probed again; the upsert keeps what is stored for them.
        if (!unchangedSinceScanned(known, () => thumbCachePath(storedPath), existsSync)) {
          const result = await probeAndThumbnail(storedPath, kind)
          fps = result.fps
          frameCount = result.frameCount
          duration = result.duration
          codec = result.codec
          thumbPath = result.thumbPath
        }
      } catch (err) {
        skipped.push(`${filePath} (probe failed: ${(err as Error).message})`)
      }

      probed.push({ filePath: storedPath, fileName, kind, capturedAt, fps, frameCount, duration, codec, thumbPath })
    }

    const date = visitDate(folder, probed.map((r) => r.fileName))

    db.transaction(() => {
      if (!seenPatients.has(parsed.patientId)) {
        upsertPatient.run(parsed.patientId, parsed.name)
      }

      upsertAssessment.run(parsed.patientId, folderPath, folderName, date)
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

