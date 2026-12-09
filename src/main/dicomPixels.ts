// Electron-free rules for turning uncompressed DICOM pixel data into something ffmpeg reads correctly
// (BUG-REVIEW A-29, E-74, E-75).

export type RawPixelFormat = 'gray8' | 'rgb24' | 'gray16le'

export interface PixelTags {
  samplesPerPixel: number
  bitsAllocated: number
  /** (0028,0101); defaults to bitsAllocated when absent. */
  bitsStored?: number
  /** (0028,0004), e.g. MONOCHROME2. */
  photometric?: string
  /** (0028,0006): 0 = interleaved (R1G1B1R2...), 1 = by plane. */
  planarConfiguration?: number
  /** (0028,0103): 0 unsigned, 1 two's complement. */
  pixelRepresentation?: number
}

export type PixelPlan = { ok: true; format: RawPixelFormat; filter: string | null } | { ok: false; error: string }

/**
 * The ffmpeg raw pixel format and (when needed) a video filter that make the picture look as the
 * DICOM says: MONOCHROME1 is shown inverted, 16-bit data stored in fewer bits is scaled up to the full
 * range. Combinations that cannot be shown correctly are refused instead of coming out wrong.
 */
export function planRawPixels(tags: PixelTags): PixelPlan {
  const { samplesPerPixel, bitsAllocated } = tags
  const photometric = (tags.photometric ?? '').trim().toUpperCase()
  const bitsStored = tags.bitsStored ?? bitsAllocated

  if (photometric === 'PALETTE COLOR' || photometric.startsWith('YBR')) {
    return { ok: false, error: `Unsupported colour model (${photometric}).` }
  }
  if (tags.pixelRepresentation === 1) return { ok: false, error: 'Signed pixel data is not supported.' }

  if (samplesPerPixel === 3 && bitsAllocated === 8) {
    if (tags.planarConfiguration === 1) return { ok: false, error: 'Colour data stored by plane is not supported.' }
    return { ok: true, format: 'rgb24', filter: null }
  }
  if (samplesPerPixel === 1 && (bitsAllocated === 8 || bitsAllocated === 16)) {
    const filters: string[] = []
    if (bitsAllocated === 16 && bitsStored > 0 && bitsStored < 16) {
      // 12-bit data in a 16-bit word would look nearly black: scale it to the full 16-bit range.
      // `geq` works on gray16 itself and is exact. `lutyuv` converted to YUV first (frames came out
      // white) and `lut` clips at 65280. Without nearest interpolation the last column is wrong.
      filters.push(`geq=lum=clip(lum(X\\,Y)*${2 ** (16 - bitsStored)}\\,0\\,65535):interpolation=nearest`)
    }
    if (photometric === 'MONOCHROME1') filters.push('negate')
    return { ok: true, format: bitsAllocated === 8 ? 'gray8' : 'gray16le', filter: filters.length ? filters.join(',') : null }
  }
  return { ok: false, error: `Unsupported pixel format (samples/pixel=${samplesPerPixel}, bits=${bitsAllocated}).` }
}

/** Bytes of one frame, or 0 when the geometry is unusable (E-74: a missing size must not reach ffmpeg as 0x0). */
export function frameByteSize(rows: number, columns: number, samplesPerPixel: number, bitsAllocated: number): number {
  if (!rows || !columns || !samplesPerPixel || !bitsAllocated) return 0
  return rows * columns * samplesPerPixel * (bitsAllocated / 8)
}
