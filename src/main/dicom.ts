import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as dicomParser from 'dicom-parser'
import { cacheDir, encodeJpegSequence, encodeRawVideo } from './ffmpeg'
import { writeAll } from './writeAll'
import { parseDicomDir } from './dicomDir'
import { readInstanceHeader, timingOf, windowOf } from './dicomHeader'
import { DEFAULT_DICOM_FPS, bitLayoutError, fragmentsForFrame, frameByteSize, planRawPixels, windowFilter, type GreyRange, type PixelPlan } from './dicomPixels'
import { TS_JPEG_LOSSLESS_SV1, TS_RLE_LOSSLESS, decodeJpegLosslessFrame, decodeRleFrame, jpegPrecision, markRgbJpeg, unsupportedSyntaxMessage } from './dicomCodecs'
import { WRONG_SERIES_MESSAGE, createIdentityCheck, identityOf } from './dicomIdentity'
import { discardPartial, registerPartial } from './partials'
import type { DicomDirResult, DicomIdentity } from '@shared/types'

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

// Series key (see `seriesKeys` in dicomDir.ts) → its instance files, for every DICOM source read this
// session. Merged (not replaced) on each read: series keys are globally unique, so jobs queued from an
// earlier disc/folder keep finding their files, and re-reading a disc copy points the same series at the
// copied files. Kept here rather than in the IPC payload (DicomSeriesSummary), which carries no file lists.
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

/** `dicom-parser` throws plain strings too. */
const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// The frame loops are synchronous: they give the event loop a turn so Pause and Cancel can arrive (CR-53).
async function checkpoint(signal: AbortSignal | undefined): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve))
  if (signal?.aborted) throw new Error('Aborted')
}

/**
 * Decodes the `files` of one DICOM series, in order, into a playable MP4 -- or, with
 * `lossless`, a Matroska file holding the source pixels (CR-14) -- written to `destPath`. Uncompressed, RLE Lossless, JPEG Lossless (process 14, SV1)
 * and JPEG baseline/extended transfer syntaxes are supported (D10) -- anything else returns a typed
 * per-series error naming the syntax instead of throwing, per the spec's DICOM-import decision.
 * `windowFile` is the file whose window the pictures are shown with, when `files` is only a clip of a
 * series: its clips then look alike (N38). `onProgress` gets the share of the encode done (0-1).
 */
export async function decodeSeries(
  series: { key: string; files: readonly string[]; identity?: DicomIdentity; windowFile?: string },
  destPath: string,
  signal?: AbortSignal,
  lossless = false,
  onProgress?: (fraction: number) => void
): Promise<DecodeOk | DecodeErr> {
  const { files } = series
  if (files.length === 0) {
    return { error: 'This series is no longer available -- add the DICOM source again and retry.' }
  }

  const workDir = join(cacheDir(), `dicom-${series.key.replace(/[^a-zA-Z0-9.-]/g, '_')}-${Date.now()}`)
  // Registered before it exists, so a crash or kill mid-decode leaves no decoded frames in the cache (E-60).
  registerPartial(workDir)
  mkdirSync(workDir, { recursive: true })

  try {
    let transferSyntax: string | null = null
    let rows = 0
    let columns = 0
    let photometric = ''
    let fps = DEFAULT_DICOM_FPS
    // The first file's, for the whole series: one that changed between frames would make the video flicker.
    let window: GreyRange | null = null
    // Not read a second time when its turn comes: the disc may be slow (N42).
    let first: { path: string; ds: dicomParser.DataSet } | null = null
    const parse = async (filePath: string): Promise<dicomParser.DataSet | null> => {
      if (first?.path === filePath) {
        const { ds } = first
        first = null
        return ds
      }
      try {
        return dicomParser.parseDicom(new Uint8Array(await readFile(filePath, { signal })))
      } catch {
        return null
      }
    }
    // Every file is checked as it is decoded: the disc may have been changed at any time (N35).
    const identity = createIdentityCheck(series.identity)

    // Decide the decode path from the first readable instance; every other instance must match it.
    for (const filePath of files) {
      await checkpoint(signal)
      const ds = await parse(filePath)
      if (!ds) continue
      if (!identity.accepts(identityOf(ds))) return { error: WRONG_SERIES_MESSAGE }
      transferSyntax = ds.string('x00020010')?.trim() ?? null
      rows = ds.uint16('x00280010') ?? 0
      columns = ds.uint16('x00280011') ?? 0
      photometric = (ds.string('x00280004') ?? '').trim().toUpperCase()
      fps = timingOf(ds)
      if (!lossless) {
        const { windowFile } = series
        const header = windowFile && windowFile !== filePath ? await readInstanceHeader(windowFile) : null
        window = header ? header.window : windowOf(ds)
      }
      first = { path: filePath, ds }
      break
    }

    if (!transferSyntax) return { error: 'Could not read any instance in this series.' }
    if (!rows || !columns) return { error: 'This series has no frame size.' }

    /** The same checks for every instance, whichever path decodes it (F25). */
    const mismatch = (ds: dicomParser.DataSet): string | null => {
      if (!identity.accepts(identityOf(ds))) return WRONG_SERIES_MESSAGE
      if ((ds.string('x00020010')?.trim() ?? null) !== transferSyntax) return 'This series mixes transfer syntaxes.'
      if ((ds.uint16('x00280010') ?? rows) !== rows || (ds.uint16('x00280011') ?? columns) !== columns) {
        return 'This series mixes frame sizes, which is not supported.'
      }
      if ((ds.string('x00280004') ?? '').trim().toUpperCase() !== photometric) return 'This series mixes colour models, which is not supported.'
      return null
    }
    const watch = (totalFrames: number) => ({ totalFrames, onProgress })

    const decoder = transferSyntax === TS_RLE_LOSSLESS ? 'rle' : transferSyntax === TS_JPEG_LOSSLESS_SV1 ? 'jpeg-lossless' : null
    if (UNCOMPRESSED_TRANSFER_SYNTAXES.has(transferSyntax) || decoder) {
      const rawPath = join(workDir, 'frames.raw')
      let plan: Extract<PixelPlan, { ok: true }> | null = null
      let totalFrames = 0
      // Frames are appended to a file as each instance is read, so a long series is never held in memory (A-22).
      const out = openSync(rawPath, 'w')
      try {
        for (const filePath of files) {
          await checkpoint(signal)
          const ds = await parse(filePath)
          if (!ds) return { error: 'Could not parse an instance in this series.' }
          const wrong = mismatch(ds)
          if (wrong) return { error: wrong }
          const bitsAllocated = ds.uint16('x00280100') ?? 8
          const samplesPerPixel = ds.uint16('x00280002') ?? 1

          const thisPlan = planRawPixels({
            samplesPerPixel,
            bitsAllocated,
            bitsStored: ds.uint16('x00280101'),
            highBit: ds.uint16('x00280102'),
            photometric: ds.string('x00280004'),
            // The decoders below give interleaved samples whatever the tag says.
            planarConfiguration: decoder ? 0 : ds.uint16('x00280006'),
            pixelRepresentation: ds.uint16('x00280103'),
            window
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
          const frameBytes = frameByteSize(rows, columns, samplesPerPixel, bitsAllocated)
          totalFrames += frames
          if (!decoder) {
            const wanted = frameBytes * frames
            if (pixelEl.length < wanted) return { error: 'An instance in this series has less pixel data than its size says.' }
            const bytes = ds.byteArray
            writeAll((offset, length) => writeSync(out, bytes, offset, length), pixelEl.dataOffset, wanted)
            continue
          }
          for (let f = 0; f < frames; f++) {
            if (f % 10 === 9) await checkpoint(signal)
            let decoded: Uint8Array
            try {
              const encoded = encapsulatedFrame(ds, pixelEl, f, frames, decoder === 'jpeg-lossless')
              if (decoder === 'rle') decoded = decodeRleFrame(encoded, rows * columns, samplesPerPixel, bitsAllocated / 8)
              else {
                const frame = decodeJpegLosslessFrame(encoded, bitsAllocated / 8)
                if (frame.width !== columns || frame.height !== rows || frame.components !== samplesPerPixel) {
                  return { error: 'A compressed frame in this series does not match its stated size.' }
                }
                decoded = frame.samples
              }
            } catch (err) {
              return { error: `Could not decode a compressed frame in this series: ${reasonOf(err)}` }
            }
            if (decoded.length !== frameBytes) return { error: 'A compressed frame in this series does not match its stated size.' }
            writeAll((offset, length) => writeSync(out, decoded, offset, length), 0, decoded.length)
          }
        }
      } finally {
        closeSync(out)
      }

      if (!plan) return { error: 'Could not determine a pixel format for this series.' }
      await encodeRawVideo(rawPath, columns, rows, plan.format, fps, destPath, signal, plan.filter, lossless, watch(totalFrames))
      return { path: destPath }
    }

    if (JPEG_BASELINE_TRANSFER_SYNTAXES.has(transferSyntax)) {
      const negate = photometric === 'MONOCHROME1'
      // A stream copy can't invert the picture, so it would come out as a negative.
      if (negate && lossless) return { error: 'This MONOCHROME1 JPEG series can only be converted to MP4, not to the lossless archive.' }
      let frameIndex = 0
      for (const filePath of files) {
        await checkpoint(signal)
        const ds = await parse(filePath)
        if (!ds) return { error: 'Could not parse an instance in this series.' }
        const wrong =
          mismatch(ds) ?? bitLayoutError({ bitsAllocated: ds.uint16('x00280100') ?? 8, bitsStored: ds.uint16('x00280101'), highBit: ds.uint16('x00280102') })
        if (wrong) return { error: wrong }
        const pixelEl = ds.elements['x7fe00010']
        if (!pixelEl) return { error: 'An instance in this series has no pixel data.' }
        const numberOfFrames = Number(ds.intString('x00280008')) || 1

        for (let f = 0; f < numberOfFrames; f++) {
          // A multi-frame instance can hold the whole series.
          if (f % 25 === 24) await checkpoint(signal)
          let frameBytes: Uint8Array
          let precision: number
          try {
            frameBytes = encapsulatedFrame(ds, pixelEl, f, numberOfFrames, true)
            precision = jpegPrecision(frameBytes)
          } catch {
            return { error: 'Could not extract a compressed frame from this series.' }
          }
          if (precision > (ds.uint16('x00280100') ?? 8)) return { error: 'A compressed frame in this series has more bits than the file says.' }
          frameIndex++
          await writeFile(join(workDir, `frame_${String(frameIndex).padStart(5, '0')}.jpg`), photometric === 'RGB' ? markRgbJpeg(frameBytes) : frameBytes)
        }
      }
      if (frameIndex === 0) return { error: 'This series has no readable frames.' }
      await encodeJpegSequence(workDir, fps, destPath, signal, lossless, watch(frameIndex), negate, window && photometric.startsWith('MONOCHROME') ? windowFilter(window, 8, 8) : null)
      return { path: destPath }
    }

    return { error: unsupportedSyntaxMessage(transferSyntax) }
  } finally {
    // Removes it and forgets it; a folder still locked stays registered for the next sweep.
    discardPartial(workDir)
  }
}

/**
 * Frame `index` of encapsulated Pixel Data: by the Basic Offset Table when there is one, else by
 * fragment count, else (JPEG only) by splitting the stream at its end-of-image markers.
 */
function encapsulatedFrame(ds: dicomParser.DataSet, pixelEl: dicomParser.DataSet['elements'][string], index: number, frames: number, jpeg: boolean): Uint8Array {
  if (pixelEl.basicOffsetTable && pixelEl.basicOffsetTable.length > 0) return dicomParser.readEncapsulatedImageFrame(ds, pixelEl, index)
  const range = fragmentsForFrame(index, frames, pixelEl.fragments?.length ?? 0)
  if (range) return dicomParser.readEncapsulatedPixelDataFromFragments(ds, pixelEl, range.start, range.count)
  if (!jpeg) throw new Error('Its frames cannot be told apart.')
  pixelEl.basicOffsetTable = dicomParser.createJPEGBasicOffsetTable(ds, pixelEl)
  return dicomParser.readEncapsulatedImageFrame(ds, pixelEl, index)
}
