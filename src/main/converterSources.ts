import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { isDicomFile, readInstanceHeader, type DicomInstanceHeader } from './dicomHeader'
import { isUnder } from './discCopies'
import { walkFiles } from './folderWalk'
import { IMAGE_EXT } from './mediaTypes'
import { pathKey } from './pathKey'
import type { ConverterSourceItem, ConverterSourceScan, DicomDirResult, DicomSeriesSummary } from '@shared/types'

// What "Add source…" turns a picked set of files, or a folder, into. Electron-free; the DICOMDIR
// reader is passed in (it lives in dicom.ts, which needs Electron).

/** Every video type the Converter reads. Wider than what the library imports (mediaTypes.ts). */
export const CONVERTER_VIDEO_EXTENSIONS = ['avi', 'mp4', 'mov', 'mkv', 'webm', 'wmv', 'mpg', 'mpeg', 'm4v', 'flv', '3gp', 'ts', 'mts', 'm2ts', 'vob', 'ogv']
export const CONVERTER_IMAGE_EXTENSIONS = [...IMAGE_EXT].map((e) => e.slice(1))

const VIDEO = new Set(CONVERTER_VIDEO_EXTENSIONS.map((e) => `.${e}`))

export function converterKind(path: string): 'video' | 'image' | null {
  const ext = extname(path).toLowerCase()
  if (VIDEO.has(ext)) return 'video'
  return IMAGE_EXT.has(ext) ? 'image' : null
}

const isDicomDirName = (path: string): boolean => basename(path).toUpperCase() === 'DICOMDIR'

/** Groups loose instance headers into series (one per patient and series), instances in instance-number order. */
export function groupSeries(headers: DicomInstanceHeader[]): DicomSeriesSummary[] {
  const groups = new Map<string, DicomInstanceHeader[]>()
  for (const h of headers) {
    // Without a Series UID, a folder's instances of one series number belong together.
    const series = h.seriesUid || `${dirname(h.path)}|${h.seriesNumber}|${h.seriesDescription}`
    const key = JSON.stringify([h.patientId, h.patientName, series])
    const list = groups.get(key)
    if (list) list.push(h)
    else groups.set(key, [h])
  }

  return [...groups].map(([key, list]) => {
    list.sort(
      (a, b) =>
        (a.instanceNumber ?? Number.MAX_SAFE_INTEGER) - (b.instanceNumber ?? Number.MAX_SAFE_INTEGER) ||
        a.path.localeCompare(b.path, undefined, { numeric: true })
    )
    // The same instance copied into two places is listed once. The number is compared too: a faulty
    // anonymiser can give every instance one UID.
    const seen = new Set<string>()
    const files: string[] = []
    for (const h of list) {
      const id = h.sopUid && `${h.sopUid}|${h.instanceNumber}`
      if (id && seen.has(id)) continue
      seen.add(id)
      files.push(h.path)
    }
    const first = list[0]
    // The key names the files, not just the DICOM series: adding more of a series later, or another
    // patient with the same Series UID, must not replace an entry already in the source list.
    const seriesUid = `loose-${createHash('sha1').update(JSON.stringify([key, files])).digest('hex')}`
    return {
      seriesUid,
      seriesDescription: first.seriesDescription || 'Series',
      patientName: first.patientName,
      patientId: first.patientId,
      studyDate: first.studyDate,
      instanceCount: files.length,
      dicomFiles: files
    }
  })
}

/** Gives each file already in the library its visit; `rows` come oldest first, and the oldest wins. */
export function attachVisits(
  items: ConverterSourceItem[],
  rows: { file_path: string; assessment_id: number }[],
  platform: string = process.platform
): ConverterSourceItem[] {
  const visits = new Map<string, number>()
  for (const r of rows) {
    const key = pathKey(r.file_path, platform)
    if (!visits.has(key)) visits.set(key, r.assessment_id)
  }
  return items.map((s) => ({ ...s, assessmentId: (s.filePath && visits.get(pathKey(s.filePath, platform))) || null }))
}

export interface DiscReader {
  /** The DICOMDIR at a folder or one level down; null if none. */
  findDicomDir: (folder: string) => string | null | Promise<string | null>
  readDicomDir: (root: string) => DicomDirResult | Promise<DicomDirResult>
  /** The instance files `readDicomDir` found for a series. */
  seriesFiles: (seriesUid: string) => readonly string[]
}

/**
 * Sorts what was picked into videos/pictures (ready to add) and DICOM series (to be ticked).
 * `mode` 'folder' walks `paths[0]`; 'files' takes `paths` as they are.
 */
export async function scanSources(
  paths: string[],
  mode: 'files' | 'folder',
  disc: DiscReader,
  limits: { maxFiles?: number; maxDepth?: number } = {}
): Promise<ConverterSourceScan> {
  let files = paths
  let truncated = false
  let dicomDir: string | null = null
  if (mode === 'folder') {
    files = []
    if (paths[0]) {
      ;({ truncated } = await walkFiles(paths[0], ({ path }) => files.push(path), limits))
      dicomDir = await disc.findDicomDir(paths[0])
    }
  } else {
    const picked = paths.find(isDicomDirName)
    if (picked) dicomDir = join(dirname(picked), basename(picked))
  }

  let discRoot: string | null = null
  let discSeries: DicomSeriesSummary[] = []
  let dicomErrors: string[] = []
  const covered = new Set<string>()
  const coveredSeries = new Set<string>()
  if (dicomDir) {
    const root = dirname(dicomDir)
    const result = await disc.readDicomDir(root)
    discSeries = result.series
    dicomErrors = result.errors
    if (discSeries.length > 0) discRoot = root
    for (const s of discSeries) {
      coveredSeries.add(s.seriesUid)
      for (const f of disc.seriesFiles(s.seriesUid)) covered.add(pathKey(f))
    }
  }

  const media: ConverterSourceItem[] = []
  const headers: DicomInstanceHeader[] = []
  let skipped = 0
  for (const path of files) {
    if (isDicomDirName(path) || covered.has(pathKey(path))) continue
    const kind = converterKind(path)
    if (kind) {
      media.push({ key: path, label: basename(path), filePath: path, kind, isDicom: false, assessmentId: null })
      continue
    }
    // Any other name may be DICOM (extensionless, `.dcm`, a UID with dots): the marker decides.
    let marked: boolean
    try {
      marked = await isDicomFile(path)
    } catch {
      skipped++
      continue
    }
    if (!marked) {
      // A file the user picked by hand, or one named as DICOM, is worth reporting; a stray README is not.
      if (mode === 'files' || extname(path).toLowerCase() === '.dcm') skipped++
      continue
    }
    const header = await readInstanceHeader(path)
    if (!header) skipped++
    else if (!coveredSeries.has(header.seriesUid)) headers.push(header)
  }

  return { media, series: [...discSeries, ...groupSeries(headers)], discRoot, dicomErrors, skipped, truncated }
}

/**
 * Before a series is decoded: a loose series brings its own file list; a disc series whose files
 * are no longer known (after a restart) has its DICOMDIR read again (E-14). A series added from a
 * "copy the disc first" copy reads the copy, and the original disc only when the copy is gone or
 * incomplete (CR-13).
 */
export async function restoreSeries(
  item: ConverterSourceItem,
  deps: Pick<DiscReader, 'readDicomDir' | 'seriesFiles'> & { register: (seriesUid: string, files: string[]) => void }
): Promise<void> {
  if (item.dicomFiles) {
    const missing = item.dicomFiles.filter((f) => !existsSync(f)).length
    // A count only: file paths may carry the patient's name.
    if (missing > 0) throw new Error(`${missing} of this series' ${item.dicomFiles.length} files can't be found -- add the source again.`)
    if (deps.seriesFiles(item.key).length === 0) deps.register(item.key, item.dicomFiles)
  } else if (item.dicomRoot && item.dicomFallbackRoot) {
    const copy = item.dicomRoot
    // The map may point at the disc (it was read again), or at copied files that have since been removed.
    const onCopy = (): boolean => {
      const files = deps.seriesFiles(item.key)
      return files.length > 0 && files.every((f) => isUnder(copy, f) && existsSync(f))
    }
    if (onCopy()) return
    const reread = await deps.readDicomDir(copy)
    // With no disc in the drive the second read changes nothing, so an incomplete copy's files stay listed.
    if (reread.errors.length > 0 || !onCopy()) await deps.readDicomDir(item.dicomFallbackRoot)
  } else if (deps.seriesFiles(item.key).length === 0 && item.dicomRoot) {
    await deps.readDicomDir(item.dicomRoot)
  }
}
