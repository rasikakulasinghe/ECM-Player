import { open } from 'node:fs/promises'
import * as dicomParser from 'dicom-parser'
import { frameRateFor, greyRangeOf, type GreyRange } from './dicomPixels'
import { personName, textOf } from './dicomText'

// Electron-free reading of one loose DICOM file's header (no DICOMDIR). Only the part before the
// pixel data is read, so a long cine loop is not pulled into memory just to list it.

// Most headers fit the first read; each retry reads 4 times as much, ending exactly at the cap.
const FIRST_READ = 16 * 1024
const MAX_HEADER = 64 * 1024 * 1024
const PIXEL_DATA = 'x7fe00010'

export interface DicomInstanceHeader {
  path: string
  /** Empty when the file carries none. */
  seriesUid: string
  sopUid: string
  seriesDescription: string
  seriesNumber: string
  instanceNumber: number | null
  patientName: string
  patientId: string
  studyDate: string | null
  /** Playback speed, and how many frames the file holds. */
  fps: number
  frames: number
  /** The grey values it asks to be shown (N38). */
  window: GreyRange | null
}

/** The grey values a file asks to be shown, or null (N38). */
export function windowOf(ds: dicomParser.DataSet): GreyRange | null {
  return greyRangeOf({
    center: ds.floatString('x00281050'),
    width: ds.floatString('x00281051'),
    shape: ds.string('x00281056'),
    slope: ds.floatString('x00281053'),
    intercept: ds.floatString('x00281052')
  })
}

/** Playback speed of a file, in frames per second. */
export function timingOf(ds: dicomParser.DataSet): number {
  return frameRateFor({
    frameTime: ds.floatString('x00181063'),
    frameTimeVector: ds.string('x00181065'),
    cineRate: ds.intString('x00180040'),
    recommendedRate: ds.intString('x00082144')
  })
}

/** Instance Number (0020,0013); null when there is none. */
export function instanceNumberOf(ds: Pick<dicomParser.DataSet, 'string'>): number | null {
  const n = Number.parseInt(ds.string('x00200013') ?? '', 10)
  return Number.isNaN(n) ? null : n
}

/** Sort order of a series' files: by instance number, those without one last; 0 for a tie. */
export function byInstanceNumber(a: { instanceNumber: number | null }, b: { instanceNumber: number | null }): number {
  return (a.instanceNumber ?? Number.MAX_SAFE_INTEGER) - (b.instanceNumber ?? Number.MAX_SAFE_INTEGER)
}

/** True when `bytes` (the start of a file) carry the `DICM` marker after the 128-byte preamble. */
export function hasDicomMarker(bytes: Uint8Array): boolean {
  return bytes.length >= 132 && bytes[128] === 0x44 && bytes[129] === 0x49 && bytes[130] === 0x43 && bytes[131] === 0x4d
}

async function readStart(path: string, length: number): Promise<{ bytes: Uint8Array; whole: boolean }> {
  const handle = await open(path, 'r')
  try {
    const size = (await handle.stat()).size
    const bytes = new Uint8Array(Math.min(size, length))
    let filled = 0
    while (filled < bytes.length) {
      const { bytesRead } = await handle.read(bytes, filled, bytes.length - filled, filled)
      if (bytesRead === 0) break
      filled += bytesRead
    }
    return { bytes: bytes.subarray(0, filled), whole: filled >= size }
  } finally {
    await handle.close()
  }
}

/** Whether the file at `path` starts like a DICOM file; throws when it can't be read. */
export async function isDicomFile(path: string): Promise<boolean> {
  return hasDicomMarker((await readStart(path, 132)).bytes)
}

/** The header of the DICOM image at `path`; null when it can't be read or holds no picture. */
export async function readInstanceHeader(path: string): Promise<DicomInstanceHeader | null> {
  try {
    for (let length = FIRST_READ; length <= MAX_HEADER; length *= 4) {
      const { bytes, whole } = await readStart(path, length)
      if (!hasDicomMarker(bytes)) return null
      let ds: dicomParser.DataSet | null = null
      try {
        ds = dicomParser.parseDicom(bytes, { untilTag: PIXEL_DATA })
      } catch {
        // Cut off mid-element: read further (below), unless this was already the whole file.
      }
      if (!ds?.elements[PIXEL_DATA]) {
        if (whole) return null
        continue
      }
      if (!ds.uint16('x00280010') || !ds.uint16('x00280011')) return null
      return {
        path,
        seriesUid: ds.string('x0020000e') ?? '',
        sopUid: ds.string('x00080018') ?? '',
        seriesDescription: textOf(ds, 'x0008103e') ?? '',
        seriesNumber: ds.string('x00200011') ?? '',
        instanceNumber: instanceNumberOf(ds),
        patientName: personName(ds) ?? '',
        patientId: textOf(ds, 'x00100020') ?? '',
        studyDate: ds.string('x00080020') ?? null,
        fps: timingOf(ds),
        frames: Number(ds.intString('x00280008')) || 1,
        window: windowOf(ds)
      }
    }
    return null
  } catch {
    return null
  }
}
