// Electron-free rules for turning uncompressed DICOM pixel data into something ffmpeg reads correctly
// (BUG-REVIEW A-29, E-74, E-75).

export type RawPixelFormat = 'gray8' | 'rgb24' | 'gray16le'

/** Where a sample's bits sit in its word. */
export interface BitLayout {
  bitsAllocated: number
  /** (0028,0101); defaults to bitsAllocated when absent. */
  bitsStored?: number
  /** (0028,0102); defaults to bitsStored - 1 when absent. */
  highBit?: number
}

export interface PixelTags extends BitLayout {
  samplesPerPixel: number
  /** (0028,0004), e.g. MONOCHROME2. */
  photometric?: string
  /** (0028,0006): 0 = interleaved (R1G1B1R2...), 1 = by plane. */
  planarConfiguration?: number
  /** (0028,0103): 0 unsigned, 1 two's complement. */
  pixelRepresentation?: number
  /** Shows only this range of grey values (N38). Left out for the lossless archive, which keeps them all. */
  window?: GreyRange | null
}

/** The tags that say which values a viewer shows, from black to white (N38). */
export interface WindowTags {
  /** (0028,1050) and (0028,1051). */
  center?: number
  width?: number
  /** (0028,1056): LINEAR when absent. */
  shape?: string
  /** (0028,1053) and (0028,1052): the window counts in rescaled values. */
  slope?: number
  intercept?: number
}

/** Stored values shown as black and as white. */
export interface GreyRange {
  black: number
  white: number
}

/** The range of stored values a DICOM window shows, or null when there is none that makes sense. */
export function greyRangeOf({ center, width, shape = 'LINEAR', slope = 1, intercept = 0 }: WindowTags): GreyRange | null {
  if (center === undefined || width === undefined || ![center, width, slope, intercept].every(Number.isFinite) || slope === 0) return null
  const exact = shape.trim().toUpperCase() === 'LINEAR_EXACT'
  // LINEAR is defined over width - 1 steps around center - 0.5 (PS3.3 C.11.2.1.2).
  const half = exact ? width / 2 : (width - 1) / 2
  const middle = exact ? center : center - 0.5
  if (shape.trim().toUpperCase() === 'SIGMOID' || half <= 0) return null
  return { black: (middle - half - intercept) / slope, white: (middle + half - intercept) / slope }
}

/** A number as an ffmpeg expression reads it: no exponent, and a sign that can follow another one. */
const term = (n: number): string => `(${Number(n.toFixed(6))})`

/**
 * The filter that spreads a range of stored grey over black to white, on gray8 or gray16. Null when the
 * range misses every value the samples can have, which would leave a blank picture.
 */
export function windowFilter({ black, white }: GreyRange, bitsAllocated: number, bitsStored: number): string | null {
  const top = 2 ** bitsStored - 1
  if (Math.max(black, white) <= 0 || Math.min(black, white) >= top) return null
  const full = 2 ** bitsAllocated - 1
  const value = `(bitand(lum(X\\,Y)\\,${top})-${term(black)})/${term(white - black)}*${full}`
  return `geq=lum=clip(round(${value})\\,0\\,${full}):interpolation=nearest`
}

export type PixelPlan = { ok: true; format: RawPixelFormat; filter: string | null } | { ok: false; error: string }

/** Why samples laid out like this can't be read, or null: they must fill the low bits of their word (N37). */
export function bitLayoutError({ bitsAllocated, bitsStored = bitsAllocated, highBit = bitsStored - 1 }: BitLayout): string | null {
  if (bitsStored >= 1 && bitsStored <= bitsAllocated && highBit === bitsStored - 1) return null
  return `Unsupported bit layout (allocated=${bitsAllocated}, stored=${bitsStored}, high bit=${highBit}).`
}

/**
 * The ffmpeg raw pixel format and (when needed) a video filter that make the picture look as the
 * DICOM says: MONOCHROME1 is shown inverted, grey stored in fewer bits than its word has is scaled up to
 * the full range, without whatever the unused bits hold (such as old overlays, N37). Combinations that cannot be shown correctly are refused instead of coming out wrong.
 */
export function planRawPixels(tags: PixelTags): PixelPlan {
  const { samplesPerPixel, bitsAllocated } = tags
  const photometric = (tags.photometric ?? '').trim().toUpperCase()
  const bitsStored = tags.bitsStored ?? bitsAllocated

  if (photometric === 'PALETTE COLOR' || photometric.startsWith('YBR')) {
    return { ok: false, error: `Unsupported colour model (${photometric}).` }
  }
  if (tags.pixelRepresentation === 1) return { ok: false, error: 'Signed pixel data is not supported.' }

  const layoutError = bitLayoutError(tags)
  if (layoutError) return { ok: false, error: layoutError }

  if (samplesPerPixel === 3 && bitsAllocated === 8) {
    if (bitsStored < 8) return { ok: false, error: `Colour data stored in ${bitsStored} bits is not supported.` }
    if (tags.planarConfiguration === 1) return { ok: false, error: 'Colour data stored by plane is not supported.' }
    return { ok: true, format: 'rgb24', filter: null }
  }
  if (samplesPerPixel === 1 && (bitsAllocated === 8 || bitsAllocated === 16)) {
    const filters: string[] = []
    const windowed = tags.window ? windowFilter(tags.window, bitsAllocated, bitsStored) : null
    if (windowed) filters.push(windowed)
    else if (bitsStored < bitsAllocated) {
      // 12-bit data in a 16-bit word would look nearly black: scale it to the full 16-bit range.
      // `geq` works on gray16 itself and is exact. `lutyuv` converted to YUV first (frames came out
      // white) and `lut` clips at 65280. Without nearest interpolation the last column is wrong.
      // The mask keeps the stored bits, so the result always fits.
      filters.push(`geq=lum=bitand(lum(X\\,Y)\\,${2 ** bitsStored - 1})*${2 ** (bitsAllocated - bitsStored)}:interpolation=nearest`)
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

/** The timing tags a frame rate can come from (F24); each undefined when absent. */
export interface TimingTags {
  /** Frame Time (0018,1063), ms. */
  frameTime?: number
  /** Frame Time Vector (0018,1065), ms: the first entry is 0, each other the time since the frame before. */
  frameTimeVector?: string
  /** Cine Rate (0018,0040), frames per second. */
  cineRate?: number
  /** Recommended Display Frame Rate (0008,2144), frames per second. */
  recommendedRate?: number
}

/** Fallback when an instance says nothing about timing. */
export const DEFAULT_DICOM_FPS = 15

/**
 * Playback rate of a cine loop (F24): Frame Time, else the mean of the Frame Time Vector, else Cine Rate,
 * else the Recommended Display Frame Rate, else 15. Nonsensical values (0, negative, over 1000) are skipped.
 */
export function frameRateFor(tags: TimingTags): number {
  const fromMs = (ms: number | undefined): number | null => (ms !== undefined && ms > 0 ? 1000 / ms : null)
  const vector = (tags.frameTimeVector ?? '')
    .split('\\')
    .slice(1)
    .map(Number)
    .filter((v) => Number.isFinite(v) && v > 0)
  const candidates = [
    fromMs(tags.frameTime),
    vector.length ? fromMs(vector.reduce((a, b) => a + b, 0) / vector.length) : null,
    tags.cineRate ?? null,
    tags.recommendedRate ?? null
  ]
  return candidates.find((fps): fps is number => fps !== null && Number.isFinite(fps) && fps > 0 && fps <= 1000) ?? DEFAULT_DICOM_FPS
}

/**
 * Which fragments of encapsulated Pixel Data hold frame `index` when there is no Basic Offset Table:
 * one fragment per frame when the counts match, all of them for a single frame; null when it can't be
 * told (a JPEG stream is then split at its end-of-image markers instead).
 */
export function fragmentsForFrame(index: number, frames: number, fragments: number): { start: number; count: number } | null {
  if (frames === 1) return { start: 0, count: fragments }
  if (frames === fragments) return { start: index, count: 1 }
  return null
}
