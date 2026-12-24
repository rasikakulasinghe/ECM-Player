import { createHash } from 'node:crypto'
import { access } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { seriesKeyOf } from './converterPlan'
import { byInstanceNumber, isDicomFile, readInstanceHeader, type DicomInstanceHeader } from './dicomHeader'
import { isUnder } from './discCopies'
import { walkFiles } from './folderWalk'
import { mapLimit } from './mapLimit'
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
    list.sort((a, b) => byInstanceNumber(a, b) || a.path.localeCompare(b.path, undefined, { numeric: true }))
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
      identity: { seriesUid: first.seriesUid.trim(), patientId: first.patientId.trim(), patientName: first.patientName },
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
  /** Of a series the disc lists, but not in its list. */
  const unlisted: DicomInstanceHeader[] = []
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
    else if (coveredSeries.has(header.seriesUid)) unlisted.push(header)
    else headers.push(header)
  }

  // Such a file can't be converted with its series, so it counts as skipped, unless it is only a second copy
  // of a listed picture (N39). The listed files are read for that only when there is something to compare.
  for (const seriesUid of new Set(unlisted.map((h) => h.seriesUid))) {
    const listed = await mapLimit(disc.seriesFiles(seriesUid), 4, readInstanceHeader)
    const pictures = new Set(listed.map((h) => h?.sopUid).filter(Boolean))
    skipped += unlisted.filter((h) => h.seriesUid === seriesUid && !pictures.has(h.sopUid)).length
  }

  return { media, series: [...discSeries, ...groupSeries(headers)], discRoot, dicomErrors, skipped, truncated }
}

const MISSING_HINT = 'Check that the right disc or folder is there, then retry.'

/**
 * The files of a series about to be decoded: a loose series brings its own list; a disc series whose files
 * aren't known in full (after a restart) has its DICOMDIR read again (E-14). A series added from a "copy
 * the disc first" copy reads the copy, and the original disc only when the copy is gone or incomplete (CR-13).
 *
 * Throws, with a count, when there are fewer files than when the series was added (N34). The DICOMDIR's
 * own errors cover the whole disc, so they only decide for an item saved without a count, whose DICOMDIR
 * is read every time: the list in memory may come from a read that had errors.
 *
 * `deps.signal` ends it between files: a slow disc can take long (N42).
 *
 * A clip gets its own files only (N33). It names them by position, so the series must be the one it was
 * split from, file for file.
 */
export async function restoreSeries(
  item: ConverterSourceItem,
  deps: Pick<DiscReader, 'readDicomDir' | 'seriesFiles'> & { register: (seriesUid: string, files: string[]) => void; signal?: AbortSignal }
): Promise<readonly string[]> {
  const files = await wholeSeries(item, deps)
  const clip = item.dicomClip
  if (!clip) return files
  if (files.length !== item.dicomFileCount) throw new Error('The files of this series have changed since it was added -- add the source again.')
  return files.slice(clip.start, clip.start + clip.count)
}

/** How many of `files` are there. Without blocking: a slow disc can take seconds (N42). */
async function countThere(files: readonly string[], signal: AbortSignal | undefined): Promise<number> {
  const there = await mapLimit(files, 4, async (file) => {
    if (signal?.aborted) throw new Error('Aborted')
    return access(file).then(() => true, () => false)
  })
  return there.filter(Boolean).length
}

async function wholeSeries(
  item: ConverterSourceItem,
  deps: Pick<DiscReader, 'readDicomDir' | 'seriesFiles'> & { register: (seriesUid: string, files: string[]) => void; signal?: AbortSignal }
): Promise<readonly string[]> {
  const key = seriesKeyOf(item)
  if (item.dicomFiles) {
    const missing = item.dicomFiles.length - (await countThere(item.dicomFiles, deps.signal))
    // A count only: file paths may carry the patient's name.
    if (missing > 0) throw new Error(`${missing} of this series' ${item.dicomFiles.length} files can't be found -- add the source again.`)
    if (deps.seriesFiles(key).length === 0) deps.register(key, item.dicomFiles)
    return item.dicomFiles
  }
  const listed = (): readonly string[] => deps.seriesFiles(key)
  const wanted = item.dicomFileCount
  const complete = async (): Promise<boolean> => wanted !== undefined && listed().length >= wanted && (await countThere(listed(), deps.signal)) === listed().length

  // The list may point at the disc (it was read again) although the copy is there.
  const copy = item.dicomFallbackRoot ? item.dicomRoot : undefined
  if ((!copy || listed().every((f) => isUnder(copy, f))) && (await complete())) return listed()

  const roots = [item.dicomRoot, item.dicomFallbackRoot].filter((r): r is string => !!r)
  for (const root of roots) {
    if (deps.signal?.aborted) throw new Error('Aborted')
    // A disc that isn't there changes nothing: the files last found stay listed.
    const { errors } = await deps.readDicomDir(root)
    if (wanted === undefined ? errors.length === 0 && listed().length > 0 : await complete()) return listed()
  }
  if (wanted === undefined) {
    throw new Error(`This series can't be found, or some of the files its disc lists are missing. ${MISSING_HINT}`)
  }
  const found = await countThere(listed(), deps.signal)
  throw new Error(`${Math.max(1, wanted - found)} of this series' ${wanted} files can't be found. ${MISSING_HINT}`)
}
