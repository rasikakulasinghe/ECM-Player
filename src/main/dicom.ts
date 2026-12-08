import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import * as dicomParser from 'dicom-parser'
import { cacheDir, encodeJpegSequence, encodeRawVideo } from './ffmpeg'
import { writeAll } from './writeAll'
import { parseDicomDir } from './dicomDir'
import { frameByteSize, planRawPixels, type PixelPlan } from './dicomPixels'
import { discardPartial, registerPartial } from './partials'
import type { DicomDirResult, DicomSeriesSummary } from '@shared/types'

export { findDicomDir } from './dicomDir'

// Reading files off an OS-mounted CD/DVD/USB or a plain folder is the full
// extent of what adding DICOM means here -- no low-level optical-drive/ISO
// access, per the spec's Never-rule.

const UNCOMPRESSED_TRANSFER_SYNTAXES = new Set([
  '1.2.840.10008.1.2', // Implicit VR Little Endian
  '1.2.840.10008.1.2.1' // Explicit VR Little Endian
])
const JPEG_BASELINE_TRANSFER_SYNTAXES = new Set([
  '1.2.840.10008.1.2.4.50', // JPEG Baseline (Process 1)
  '1.2.840.10008.1.2.4.51' // JPEG Extended (Process 2 & 4)
])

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

/** Records the instance files of a series found without a DICOMDIR (see converterSources.ts). */
export function registerSeries(seriesUid: string, files: string[]): void {
  seriesInstanceFiles.set(seriesUid, files)
}

/** Parses the DICOMDIR under `rootPath` and remembers each series' files for `decodeSeries`. */
export async function readDicomDir(rootPath: string): Promise<DicomDirResult> {
  const { series, errors, files } = await parseDicomDir(rootPath)
  for (const [seriesUid, instanceFiles] of files) seriesInstanceFiles.set(seriesUid, instanceFiles)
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

// The frame loops are synchronous: they give the event loop a turn so Pause and Cancel can arrive (CR-53).
async function checkpoint(signal: AbortSignal | undefined): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve))
  if (signal?.aborted) throw new Error('Aborted')
}

/**
 * Decodes one DICOM series (previously listed via `readDicomDir`) into a
 * playable MP4 -- or, with `lossless`, a Matroska file holding the source
 * pixels (CR-14) -- written to `destPath`. Uncompressed and JPEG-baseline/
 * -extended transfer syntaxes are supported -- anything else returns a typed
 * per-series error instead of throwing, per the spec's DICOM-import decision.
 */
export async function decodeSeries(seriesUid: string, destPath: string, signal?: AbortSignal, lossless = false): Promise<DecodeOk | DecodeErr> {
  const files = seriesInstanceFiles.get(seriesUid)
  if (!files || files.length === 0) {
    return { error: 'This series is no longer available -- add the DICOM source again and retry.' }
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
          await checkpoint(signal)
          let ds: dicomParser.DataSet
          try {
            ds = dicomParser.parseDicom(new Uint8Array(readFileSync(filePath)))
          } catch {
            return { error: 'Could not parse an instance in this series.' }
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
          const bytes = ds.byteArray
          writeAll((offset, length) => writeSync(out, bytes, offset, length), pixelEl.dataOffset, wanted)
        }
      } finally {
        closeSync(out)
      }

      if (!plan) return { error: 'Could not determine a pixel format for this series.' }
      await encodeRawVideo(rawPath, columns, rows, plan.format, fps, destPath, signal, plan.filter, lossless)
      return { path: destPath }
    }

    if (JPEG_BASELINE_TRANSFER_SYNTAXES.has(transferSyntax)) {
      let frameIndex = 0
      for (const filePath of files) {
        await checkpoint(signal)
        let ds: dicomParser.DataSet
        try {
          ds = dicomParser.parseDicom(new Uint8Array(readFileSync(filePath)))
        } catch {
          return { error: 'Could not parse an instance in this series.' }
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
          // A multi-frame instance can hold the whole series.
          if (f % 25 === 24) await checkpoint(signal)
          let frameBytes: Uint8Array
          try {
            frameBytes = dicomParser.readEncapsulatedImageFrame(ds, pixelEl, f)
          } catch {
            return { error: 'Could not extract a compressed frame from this series.' }
          }
          frameIndex++
          writeFileSync(join(workDir, `frame_${String(frameIndex).padStart(5, '0')}.jpg`), Buffer.from(frameBytes))
        }
      }
      if (frameIndex === 0) return { error: 'This series has no readable frames.' }
      await encodeJpegSequence(workDir, fps, destPath, signal, lossless)
      return { path: destPath }
    }

    return { error: `Unsupported transfer syntax: ${transferSyntax}` }
  } finally {
    // Removes it and forgets it; a folder still locked stays registered for the next sweep.
    discardPartial(workDir)
  }
}

