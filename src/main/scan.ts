import { existsSync, type Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative } from 'node:path'
import { getDb } from './db'
import { classify } from './mediaTypes'
import { parseName } from './nameParse'
import { findPatientFolders, visitDate, type FolderEntry, type PatientFolderSearch } from './patientFolders'
import { thumbCachePath } from './ffmpeg'
import { getRecordingByPath, probeAndThumbnail } from './recordings'
import { unchangedSinceScanned } from './scanSkip'
import { storedScanPath, writeScannedFolder, type ScannedFile } from './recordingRows'
import { mergeSourceScans } from './scanSources'
import type { ScanResult } from '@shared/types'

// Folder and file names follow the convention parsed by `nameParse.ts`.
/**
 * A folder listing in which a junction or symbolic link to a folder counts as a folder (F17): a
 * patient folder linked into the data folder is scanned like any other.
 */
export async function readdirFollowingLinks(path: string): Promise<(FolderEntry & { isFile(): boolean })[]> {
  const entries = await readdir(path, { withFileTypes: true })
  return Promise.all(
    entries.map(async (entry): Promise<FolderEntry & { isFile(): boolean }> => {
      if (!entry.isSymbolicLink()) return entry
      const target = await stat(join(path, entry.name)).catch(() => null)
      return { name: entry.name, isDirectory: () => target?.isDirectory() ?? false, isFile: () => target?.isFile() ?? false }
    })
  )
}

/** Scans one source folder; every visit found is recorded as coming from it. Throws when the folder can't be read. */
export async function scanLibrary(rootFolder: string): Promise<ScanResult> {
  const db = getDb()
  let assessmentCount = 0
  let recordingCount = 0


  let found: PatientFolderSearch
  try {
    found = await findPatientFolders(rootFolder, readdirFollowingLinks)
  } catch (err) {
    throw new Error(`Could not read the source folder "${rootFolder}": ${(err as Error).message}`)
  }

  const { skipped } = found
  /** Folder patients already written by this scan. */
  const writtenPatients = new Set<string>()
  /** Patients the scanned visits are under (a visit can be filed under another one, N5). */
  const visitPatients = new Set<string>()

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
    const probed: ScannedFile[] = []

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
      const storedPath = storedScanPath(db, filePath)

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

    const { patientId, patientWritten } = writeScannedFolder(
      db,
      { id: parsed.patientId, name: parsed.name, alreadyWritten: writtenPatients.has(parsed.patientId) },
      { folderPath, folderName, date, sourceFolder: rootFolder },
      probed
    )
    // Only when it really was written: a later folder of the same patient still needs its row.
    if (patientWritten) writtenPatients.add(parsed.patientId)
    visitPatients.add(patientId)
    assessmentCount++
    recordingCount += probed.length
  }

  return { patients: visitPatients.size, assessments: assessmentCount, recordings: recordingCount, skipped, unreadableSources: [] }
}

/**
 * Scans each source in turn, one at a time (M5): a source that can't be read (an unplugged drive)
 * becomes a line in the skipped list and the others still scan. Throws only for an empty list.
 */
export async function scanSources(sources: readonly string[]): Promise<ScanResult> {
  return mergeSourceScans(sources, scanLibrary)
}

