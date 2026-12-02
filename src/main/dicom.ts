import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import * as dicomParser from 'dicom-parser'
import { cacheDir, encodeJpegSequenceToMp4, encodeRawVideoToMp4 } from './ffmpeg'
import { frameByteSize, planRawPixels, type PixelPlan } from './dicomPixels'
import { isOutside, isSafeRelativePath } from './packagePaths'
import { discardPartial, registerPartial } from './partials'
import type { DicomDirResult, DicomSeriesSummary } from '@shared/types'

// Reading files off an OS-mounted CD/DVD/USB (or a plain folder containing a
// DICOMDIR) is the full extent of what "Add a DICOM CD" means here -- no
// low-level optical-drive/ISO access, per the spec's Never-rule.

const UNCOMPRESSED_TRANSFER_SYNTAXES = new Set([
  '1.2.840.10008.1.2', // Implicit VR Little Endian
  '1.2.840.10008.1.2.1' // Explicit VR Little Endian
])
const JPEG_BASELINE_TRANSFER_SYNTAXES = new Set([
  '1.2.840.10008.1.2.4.50', // JPEG Baseline (Process 1)
  '1.2.840.10008.1.2.4.51' // JPEG Extended (Process 2 & 4)
])

interface SeriesAccumulator {
  seriesUid: string
  seriesDescription: string
  patientName: string
  patientId: string
  studyDate: string | null
  instanceFiles: string[]
}

// Keyed by seriesUid from the most recent `readDicomDir` call -- the
// Converter flow always reads a DICOM source immediately before converting
// it, so a single-slot cache (rather than a multi-root map) is sufficient and
// keeps the IPC payload itself (DicomSeriesSummary) free of raw file lists.
// Series UID → its instance files, for every DICOM source read this session.
// Merged (not replaced) on each read: DICOM series UIDs are globally unique, so
// jobs queued from an earlier disc/folder keep finding their files, and
// re-reading a disc copy points the same series at the copied files.
const seriesInstanceFiles = new Map<string, string[]>()

/** The instance files last read for `seriesUid` (empty if it was never read). */
export function seriesFiles(seriesUid: string): readonly string[] {
  return seriesInstanceFiles.get(seriesUid) ?? []
}

/** The DICOMDIR at `rootPath`, or one folder down (some media nest everything under a vendor folder); null if none. */
export function findDicomDir(rootPath: string): string | null {
  const direct = join(rootPath, 'DICOMDIR')
  if (existsSync(direct)) return direct

  try {
    for (const entry of readdirSync(rootPath, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toUpperCase() === 'DICOMDIR') return join(rootPath, entry.name)
    }
    // One level deep (some media nest everything under a vendor folder).
    for (const entry of readdirSync(rootPath, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const nested = join(rootPath, entry.name, 'DICOMDIR')
      if (existsSync(nested)) return nested
    }
  } catch {
    return null
  }
  return null
}

function resolveReferencedFile(dicomDirFolder: string, dataSet: dicomParser.DataSet): string | null {
  const raw = dataSet.string('x00041500')
  if (!raw) return null
  // Multi-valued VR components are backslash-joined per the DICOM standard,
  // regardless of host OS path separator conventions.
  // Split on both separators (a crafted value may use `/`) and refuse a reference that is not a
  // plain relative path, or that resolves outside the disc/folder (V-12).
  if (!isSafeRelativePath(raw)) return null
  const parts = raw.split(/[\\/]/).filter(Boolean)
  if (parts.length === 0) return null
  const joined = join(dicomDirFolder, ...parts)
  if (isOutside(dicomDirFolder, joined)) return null
  if (existsSync(joined)) return joined
  // Some burned media use the opposite case for the file name.
  const altDir = dirname(joined)
  const altName = parts[parts.length - 1]
  try {
    const found = readdirSync(altDir).find((f) => f.toLowerCase() === altName.toLowerCase())
    return found ? join(altDir, found) : null
  } catch {
    return null
  }
}

/**
 * Parses a DICOMDIR's flat directory-record sequence into series. Directory
 * records are walked in file order and grouped by the PATIENT/STUDY/SERIES/
 * IMAGE record-type transitions -- which matches every real-world DICOMDIR
 * this was tested against (burned media always writes records in
 * hierarchical order), rather than resolving the standard's NEXT/CHILD byte
 * offsets, which would need byte-exact offset arithmetic this pure
 * record-order walk avoids depending on.
 */
export function readDicomDir(rootPath: string): DicomDirResult {
  const dicomDirPath = findDicomDir(rootPath)
  if (!dicomDirPath) {
    return { series: [], errors: [`No DICOMDIR found under "${rootPath}". Point this at a folder, drive, or disc that contains one.`] }
  }

  const folder = dirname(dicomDirPath)
  const errors: string[] = []
  let dataSet: dicomParser.DataSet
  try {
    dataSet = dicomParser.parseDicom(new Uint8Array(readFileSync(dicomDirPath)))
  } catch (err) {
    return { series: [], errors: [`Could not parse DICOMDIR: ${(err as Error).message}`] }
  }

  const recordsEl = dataSet.elements['x00041220']
  if (!recordsEl?.items) {
    return { series: [], errors: ['DICOMDIR has no directory record sequence.'] }
  }

  const seriesList: SeriesAccumulator[] = []
  let currentPatientName = ''
  let currentPatientId = ''
  let currentStudyDate: string | null = null
  let current: SeriesAccumulator | null = null

  for (const item of recordsEl.items) {
    const rec = item.dataSet
    if (!rec) continue
    const recordType = rec.string('x00041430') ?? ''

    if (recordType === 'PATIENT') {
      currentPatientName = (rec.string('x00100010') ?? 'Unknown patient').replace(/\^/g, ' ').trim()
      currentPatientId = rec.string('x00100020') ?? ''
    } else if (recordType === 'STUDY') {
      currentStudyDate = rec.string('x00080020') ?? null
    } else if (recordType === 'SERIES') {
      if (current && current.instanceFiles.length > 0) seriesList.push(current)
      current = {
        seriesUid: rec.string('x0020000e') ?? randomUUID(),
        seriesDescription: rec.string('x0008103e') ?? 'Series',
        patientName: currentPatientName,
        patientId: currentPatientId,
        studyDate: currentStudyDate,
        instanceFiles: []
      }
    } else if (recordType === 'IMAGE' || recordType === 'PRIVATE') {
      if (!current) continue
      const filePath = resolveReferencedFile(folder, rec)
      if (filePath) current.instanceFiles.push(filePath)
      else errors.push(`A referenced file for series "${current.seriesDescription}" could not be found on disk.`)
    }
  }
  if (current && current.instanceFiles.length > 0) seriesList.push(current)

  for (const s of seriesList) seriesInstanceFiles.set(s.seriesUid, s.instanceFiles)

  const series: DicomSeriesSummary[] = seriesList.map((s) => ({
    seriesUid: s.seriesUid,
    seriesDescription: s.seriesDescription,
    patientName: s.patientName,
    patientId: s.patientId,
    studyDate: s.studyDate,
    instanceCount: s.instanceFiles.length,
    rootPath
  }))

  return { series, errors }
}

interface DecodeOk {
  path: string
}
interface DecodeErr {
  error: string
}

function frameRateFor(dataSet: dicomParser.DataSet): number {
  const frameTimeMs = dataSet.floatString('x00181063')
  if (frameTimeMs && frameTimeMs > 0) return 1000 / frameTimeMs
  return 15
}

/**
 * Decodes one DICOM series (previously listed via `readDicomDir`) into a
 * playable MP4, written to `destPath`. Uncompressed and JPEG-baseline/
 * -extended transfer syntaxes are supported -- anything else returns a typed
 * per-series error instead of throwing, per the spec's DICOM-import decision.
 */
export async function decodeSeriesToMp4(seriesUid: string, destPath: string, signal?: AbortSignal): Promise<DecodeOk | DecodeErr> {
  const files = seriesInstanceFiles.get(seriesUid)
  if (!files || files.length === 0) {
    return { error: 'This series is no longer available -- re-read the DICOM source and try again.' }
  }

  const workDir = join(cacheDir(), `dicom-${seriesUid.replace(/[^a-zA-Z0-9.-]/g, '_')}-${Date.now()}`)
  // Registered before it exists, so a crash or kill mid-decode leaves no decoded frames in the cache (E-60).
  registerPartial(workDir)
  mkdirSync(workDir, { recursive: true })

  try {
    let transferSyntax: string | null = null
    let rows = 0
    let columns = 0
    let fps = 15

    // Decide the decode path from the first readable instance; a series is
    // expected to share one transfer syntax and geometry across its instances.
    for (const filePath of files) {
      try {
        const ds = dicomParser.parseDicom(new Uint8Array(readFileSync(filePath)))
        transferSyntax = ds.string('x00020010') ?? null
        rows = ds.uint16('x00280010') ?? 0
        columns = ds.uint16('x00280011') ?? 0
        fps = frameRateFor(ds)
        break
      } catch {
        continue
      }
    }

    if (!transferSyntax) return { error: 'Could not read any instance in this series.' }
    if (!rows || !columns) return { error: 'This series has no frame size.' }

    if (UNCOMPRESSED_TRANSFER_SYNTAXES.has(transferSyntax)) {
      const rawPath = join(workDir, 'frames.raw')
      let plan: Extract<PixelPlan, { ok: true }> | null = null
      // Frames are appended to a file as each instance is read, so a long series is never held in memory (A-22).
      const out = openSync(rawPath, 'w')
      try {
        for (const filePath of files) {
          if (signal?.aborted) throw new Error('Aborted')
          let ds: dicomParser.DataSet
          try {
            ds = dicomParser.parseDicom(new Uint8Array(readFileSync(filePath)))
          } catch (err) {
            return { error: `Could not parse an instance in this series: ${(err as Error).message}` }
          }
          if ((ds.string('x00020010') ?? null) !== transferSyntax) return { error: 'This series mixes transfer syntaxes.' }
          const bitsAllocated = ds.uint16('x00280100') ?? 8
          const samplesPerPixel = ds.uint16('x00280002') ?? 1
          const instanceRows = ds.uint16('x00280010') ?? rows
          const instanceColumns = ds.uint16('x00280011') ?? columns
          if (instanceRows !== rows || instanceColumns !== columns) {
            return { error: 'This series mixes frame sizes, which is not supported.' }
          }

          const thisPlan = planRawPixels({
            samplesPerPixel,
            bitsAllocated,
            bitsStored: ds.uint16('x00280101'),
            photometric: ds.string('x00280004'),
            planarConfiguration: ds.uint16('x00280006'),
            pixelRepresentation: ds.uint16('x00280103')
          })
          if (!thisPlan.ok) return { error: thisPlan.error }
          if (plan !== null && (thisPlan.format !== plan.format || thisPlan.filter !== plan.filter)) {
            return { error: 'This series mixes pixel formats, which is not supported.' }
          }
          plan = thisPlan

          const pixelEl = ds.elements['x7fe00010']
          if (!pixelEl) return { error: 'An instance in this series has no pixel data.' }
          // Exactly the frames the instance declares: Pixel Data may carry padding after them.
          const frames = Number(ds.intString('x00280008')) || 1
          const wanted = frameByteSize(rows, columns, samplesPerPixel, bitsAllocated) * frames
          if (pixelEl.length < wanted) return { error: 'An instance in this series has less pixel data than its size says.' }
          writeSync(out, ds.byteArray, pixelEl.dataOffset, wanted)
        }
      } finally {
        closeSync(out)
      }

      if (!plan) return { error: 'Could not determine a pixel format for this series.' }
      await encodeRawVideoToMp4(rawPath, columns, rows, plan.format, fps, destPath, signal, plan.filter)
      return { path: destPath }
    }

    if (JPEG_BASELINE_TRANSFER_SYNTAXES.has(transferSyntax)) {
      let frameIndex = 0
      for (const filePath of files) {
        let ds: dicomParser.DataSet
        try {
          ds = dicomParser.parseDicom(new Uint8Array(readFileSync(filePath)))
        } catch (err) {
          return { error: `Could not parse an instance in this series: ${(err as Error).message}` }
        }
        if ((ds.string('x00020010') ?? null) !== transferSyntax) return { error: 'This series mixes transfer syntaxes.' }
        const pixelEl = ds.elements['x7fe00010']
        if (!pixelEl) return { error: 'An instance in this series has no pixel data.' }
        const numberOfFrames = Number(ds.intString('x00280008')) || 1

        if (!pixelEl.basicOffsetTable || pixelEl.basicOffsetTable.length === 0) {
          try {
            pixelEl.basicOffsetTable = dicomParser.createJPEGBasicOffsetTable(ds, pixelEl)
          } catch {
            // fall through -- readEncapsulatedImageFrame will throw below if this truly can't be read
          }
        }

        for (let f = 0; f < numberOfFrames; f++) {
          let frameBytes: Uint8Array
          try {
            frameBytes = dicomParser.readEncapsulatedImageFrame(ds, pixelEl, f)
          } catch (err) {
            return { error: `Could not extract a compressed frame from this series: ${(err as Error).message}` }
          }
          frameIndex++
          writeFileSync(join(workDir, `frame_${String(frameIndex).padStart(5, '0')}.jpg`), Buffer.from(frameBytes))
        }
      }
      if (frameIndex === 0) return { error: 'This series has no readable frames.' }
      await encodeJpegSequenceToMp4(workDir, fps, destPath, signal)
      return { path: destPath }
    }

    return { error: `Unsupported transfer syntax: ${transferSyntax}` }
  } finally {
    // Removes it and forgets it; a folder still locked stays registered for the next sweep.
    discardPartial(workDir)
  }
}

export function dicomDriveLooksRemovable(path: string): boolean {
  // Best-effort hint only (used for UI copy, e.g. "copy-then-convert for slow
  // discs") -- a root like "D:\" or "D:/" with no further path segments is
  // almost always a drive letter (optical/USB), not a regular folder.
  const trimmed = path.replace(/[\\/]+$/, '')
  return /^[A-Za-z]:$/.test(trimmed) || path.endsWith(`:${sep}`)
}
