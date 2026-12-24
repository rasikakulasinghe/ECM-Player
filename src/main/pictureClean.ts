import { deflateSync, inflateSync } from 'node:zlib'

/**
 * Rewrites a picture file without anything a name could be stored in (N52, ND1): comments, EXIF, XMP,
 * thumbnails, software and author tags, private data and bytes no reader looks at. The compressed picture
 * is carried over byte for byte -- never decoded or re-encoded -- together with only what is needed to show
 * it the same way: size, colour tables, resolution, colour profile (its texts blanked) and orientation.
 * It works by keeping what is known to be needed, so data of an unknown kind is dropped, not passed on.
 * Text drawn into the picture itself stays. Pure: bytes in, bytes out.
 */

/** The file can't be cleaned (unknown, damaged or unusual), so it must not leave with names hidden. */
export class CannotCleanError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'CannotCleanError'
  }
}

/** Judged by content, not by extension. Throws `CannotCleanError` for anything it does not fully understand. */
export function cleanPicture(bytes: Buffer): Buffer {
  try {
    if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return cleanJpeg(bytes)
    if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return cleanPng(bytes)
    const magic = bytes.toString('latin1', 0, 4)
    if (magic === 'II*\0' || magic === 'MM\0*') return cleanTiff(bytes)
    if (magic.startsWith('BM')) return cleanBmp(bytes)
  } catch (err) {
    // Reading past the end of a cut-off file throws a RangeError.
    if (err instanceof RangeError) throw new CannotCleanError('The picture is cut off or damaged.')
    throw err
  }
  throw new CannotCleanError('Not a JPEG, PNG, TIFF or BMP picture.')
}

// Orientation -----------------------------------------------------------------

const ORIENTATION_TAG = 0x0112

/** The orientation (1-8) in a TIFF-structured EXIF block, or null. */
function readOrientation(exif: Buffer): number | null {
  try {
    const le = exif.toString('latin1', 0, 2) === 'II'
    const u16 = (at: number): number => (le ? exif.readUInt16LE(at) : exif.readUInt16BE(at))
    const ifd = le ? exif.readUInt32LE(4) : exif.readUInt32BE(4)
    for (let i = 0; i < u16(ifd); i++) {
      const entry = ifd + 2 + i * 12
      if (u16(entry) !== ORIENTATION_TAG) continue
      const value = u16(entry + 8)
      return value >= 1 && value <= 8 ? value : null
    }
  } catch {
    // Damaged EXIF: readers ignore it too.
  }
  return null
}

/** An EXIF block holding the orientation and nothing else. */
function orientationExif(orientation: number): Buffer {
  const exif = Buffer.alloc(26)
  exif.write('II*\0', 0, 'latin1')
  exif.writeUInt32LE(8, 4)
  exif.writeUInt16LE(1, 8)
  exif.writeUInt16LE(ORIENTATION_TAG, 10)
  exif.writeUInt16LE(3, 12)
  exif.writeUInt32LE(1, 14)
  exif.writeUInt16LE(orientation, 18)
  return exif
}

// Colour profile --------------------------------------------------------------

/** Profile data types that hold numbers only. Any other (texts, names, private data) is blanked. */
const ICC_NUMERIC_TYPES = new Set(['XYZ ', 'curv', 'para', 'sf32', 'uf32', 'mft1', 'mft2', 'mAB ', 'mBA ', 'mpet', 'chrm', 'sig ', 'view', 'meas', 'cicp', 'ui08', 'ui16', 'ui32'])

/** The profile at its original size with its texts blanked, or null when it is damaged (readers then ignore it). */
function cleanIccProfile(profile: Buffer): Buffer | null {
  try {
    if (profile.toString('latin1', 36, 40) !== 'acsp') return null
    const out = Buffer.alloc(profile.length)
    const tagsEnd = 132 + profile.readUInt32BE(128) * 12
    if (tagsEnd > profile.length) return null
    profile.copy(out, 0, 0, tagsEnd)
    // The profile's checksum over the original content.
    out.fill(0, 84, 100)
    for (let entry = 132; entry < tagsEnd; entry += 12) {
      const offset = profile.readUInt32BE(entry + 4)
      const size = profile.readUInt32BE(entry + 8)
      if (offset + size > profile.length || size < 8) return null
      const numeric = ICC_NUMERIC_TYPES.has(profile.toString('latin1', offset, offset + 4))
      profile.copy(out, offset, offset, offset + (numeric ? size : 4))
    }
    return out
  } catch {
    return null
  }
}

// JPEG ------------------------------------------------------------------------

const JFIF = 'JFIF\0'
const EXIF = 'Exif\0\0'
const ICC = 'ICC_PROFILE\0'
const ADOBE = 'Adobe'
/** Frame headers (sequential, progressive, lossless, arithmetic), Huffman, arithmetic and quantisation tables, restart interval, line count. */
const JPEG_PICTURE_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf, 0xdb, 0xdc, 0xdd])
const JPEG_MAX_PAYLOAD = 0xffff - 2

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0])
  head.writeUInt16BE(payload.length + 2, 2)
  return Buffer.concat([head, payload])
}

function cleanJpeg(b: Buffer): Buffer {
  let jfif: Buffer | null = null
  let adobe: Buffer | null = null
  let orientation: number | null = null
  let sawExif = false
  const iccChunks: { seq: number; data: Buffer }[] = []
  const picture: Buffer[] = []
  let pos = 2
  for (;;) {
    if (b.readUInt8(pos) !== 0xff) throw new CannotCleanError('Damaged JPEG.')
    while (b.readUInt8(pos) === 0xff) pos++
    const marker = b[pos++]
    // Anything after the end marker (a second picture, appended data) is dropped.
    if (marker === 0xd9) break
    const length = b.readUInt16BE(pos)
    const end = pos + length
    if (length < 2 || end > b.length) throw new CannotCleanError('Damaged JPEG.')
    const payload = b.subarray(pos + 2, end)
    const starts = (id: string): boolean => payload.toString('latin1', 0, id.length) === id
    pos = end
    if (marker === 0xda) {
      // The scan's compressed data runs to the next marker that is not a restart or a stuffed byte.
      while (!(b.readUInt8(pos) === 0xff && b.readUInt8(pos + 1) !== 0 && b[pos + 1] !== 0xff && !(b[pos + 1] >= 0xd0 && b[pos + 1] <= 0xd7))) pos++
      picture.push(jpegSegment(marker, payload), b.subarray(end, pos))
    } else if (JPEG_PICTURE_MARKERS.has(marker)) {
      picture.push(jpegSegment(marker, payload))
    } else if (marker === 0xe0 && starts(JFIF) && payload.length >= 14) {
      if (!jfif) {
        jfif = Buffer.from(payload.subarray(0, 14))
        // No embedded thumbnail.
        jfif[12] = 0
        jfif[13] = 0
      }
    } else if (marker === 0xe1 && starts(EXIF)) {
      if (!sawExif) orientation = readOrientation(payload.subarray(EXIF.length))
      sawExif = true
    } else if (marker === 0xe2 && starts(ICC) && payload.length > 14) {
      iccChunks.push({ seq: payload[12], data: payload.subarray(14) })
    } else if (marker === 0xee && starts(ADOBE) && payload.length >= 12) {
      // How the colours are stored: without it some pictures show wrong colours.
      adobe ??= payload.subarray(0, 12)
    } else if (!((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) {
      throw new CannotCleanError('Unusual JPEG.')
    }
  }
  if (picture.length === 0) throw new CannotCleanError('Damaged JPEG.')

  const out: Buffer[] = [Buffer.from([0xff, 0xd8])]
  if (jfif) out.push(jpegSegment(0xe0, jfif))
  if (orientation !== null && orientation > 1) out.push(jpegSegment(0xe1, Buffer.concat([Buffer.from(EXIF, 'latin1'), orientationExif(orientation)])))
  iccChunks.sort((x, y) => x.seq - y.seq)
  const profile = iccChunks.length && iccChunks.every((c, i) => c.seq === i + 1) ? cleanIccProfile(Buffer.concat(iccChunks.map((c) => c.data))) : null
  if (profile) {
    const chunkSize = JPEG_MAX_PAYLOAD - 14
    const count = Math.ceil(profile.length / chunkSize)
    for (let i = 0; i < count; i++) {
      out.push(jpegSegment(0xe2, Buffer.concat([Buffer.from(ICC, 'latin1'), Buffer.from([i + 1, count]), profile.subarray(i * chunkSize, (i + 1) * chunkSize)])))
    }
  }
  if (adobe) out.push(jpegSegment(0xee, adobe))
  return Buffer.concat([...out, ...picture, Buffer.from([0xff, 0xd9])])
}

// PNG -------------------------------------------------------------------------

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
/** Chunks that decide how the picture looks (the last three: its animation), with the longest each can be. */
const PNG_KEPT: Record<string, number> = {
  IHDR: 13,
  PLTE: 768,
  IDAT: Infinity,
  tRNS: 256,
  gAMA: 4,
  cHRM: 32,
  sRGB: 1,
  sBIT: 4,
  cICP: 4,
  bKGD: 6,
  pHYs: 9,
  acTL: 8,
  fcTL: 26,
  fdAT: Infinity
}
const MAX_PROFILE_BYTES = 32 * 1024 * 1024

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
function crc32(bytes: Buffer): number {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

function cleanPngProfile(data: Buffer): Buffer | null {
  const nameEnd = data.indexOf(0)
  if (nameEnd < 0) return null
  try {
    const profile = cleanIccProfile(inflateSync(data.subarray(nameEnd + 2), { maxOutputLength: MAX_PROFILE_BYTES }))
    return profile && pngChunk('iCCP', Buffer.concat([Buffer.from('ICC\0\0', 'latin1'), deflateSync(profile)]))
  } catch {
    return null
  }
}

function cleanPng(b: Buffer): Buffer {
  const out: Buffer[] = [PNG_SIGNATURE]
  let sawExif = false
  for (let pos = 8; ; ) {
    const length = b.readUInt32BE(pos)
    const end = pos + 12 + length
    if (end > b.length) throw new CannotCleanError('The picture is cut off or damaged.')
    const type = b.toString('latin1', pos + 4, pos + 8)
    const data = b.subarray(pos + 8, pos + 8 + length)
    if (type === 'IEND') {
      // Anything after the end is dropped.
      out.push(pngChunk('IEND', Buffer.alloc(0)))
      return Buffer.concat(out)
    }
    if (type in PNG_KEPT && length <= PNG_KEPT[type]) out.push(b.subarray(pos, end))
    else if (type === 'iCCP') {
      const profile = cleanPngProfile(data)
      if (profile) out.push(profile)
    } else if (type === 'eXIf') {
      const orientation = sawExif ? null : readOrientation(data)
      sawExif = true
      if (orientation !== null && orientation > 1) out.push(pngChunk('eXIf', orientationExif(orientation)))
    } else if (type in PNG_KEPT || !/^[a-z]/.test(type)) {
      // A chunk the picture can't be shown without, but not as the format defines it.
      throw new CannotCleanError('Unusual PNG.')
    }
    pos = end
  }
}

// TIFF ------------------------------------------------------------------------

/**
 * Tags that decide how the picture is read and shown. All hold numbers: size, sample layout, compression,
 * where the data is, resolution, orientation, colour. Everything else (descriptions, author, software,
 * date, EXIF, GPS, XMP, sub-pictures, private tags) is dropped.
 */
const TIFF_KEPT = new Set([
  254, 255, 256, 257, 258, 259, 262, 263, 264, 265, 266, 273, 274, 277, 278, 279, 280, 281, 282, 283, 284, 290, 291, 292, 293, 296, 297, 301, 317, 318, 319, 320, 321, 322,
  323, 324, 325, 332, 334, 336, 338, 339, 340, 341, 342, 347, 529, 530, 531, 532, 34675
])
const TIFF_JPEG_TABLES = 347
const TIFF_PROFILE = 34675
const TIFF_ASCII = 2
const TIFF_UNDEFINED = 7
/** Bytes per value, by field type 1-12. */
const TIFF_TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]
const OLD_JPEG_COMPRESSION = 6
const JPEG_COMPRESSION = 7

/** Zeroes the comments and application data in the JPEG pieces a TIFF can be made of; their lengths stay. */
function blankJpegTexts(out: Buffer, start: number, length: number): void {
  const end = start + length
  if (length < 4 || out.readUInt16BE(start) !== 0xffd8) return
  for (let pos = start + 2; pos + 4 <= end; ) {
    if (out[pos] !== 0xff) throw new CannotCleanError('Damaged TIFF.')
    const marker = out[pos + 1]
    if (marker === 0xda || marker === 0xd9) return
    const size = out.readUInt16BE(pos + 2)
    const next = pos + 2 + size
    if (size < 2 || next > end) throw new CannotCleanError('Damaged TIFF.')
    // 0xee (Adobe) says how the colours are stored; its fixed part is 12 bytes.
    if (marker === 0xee) out.fill(0, Math.min(next, pos + 16), next)
    else if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef)) out.fill(0, pos + 4, next)
    pos = next
  }
}

/** Same layout as the original: every byte the kept tags don't point to becomes zero, so nothing can hide in a gap. */
function cleanTiff(b: Buffer): Buffer {
  const le = b[0] === 0x49
  const u16 = (at: number): number => (le ? b.readUInt16LE(at) : b.readUInt16BE(at))
  const u32 = (at: number): number => (le ? b.readUInt32LE(at) : b.readUInt32BE(at))
  const out = Buffer.alloc(b.length)
  let used = 0
  const keep = (start: number, length: number): void => {
    const end = Math.min(b.length, start + length)
    if (end <= start) return
    b.copy(out, start, start, end)
    used = Math.max(used, end)
  }
  keep(0, 8)

  const seen = new Set<number>()
  for (let ifd = u32(4); ifd !== 0; ) {
    if (seen.has(ifd)) throw new CannotCleanError('Damaged TIFF.')
    seen.add(ifd)
    const count = u16(ifd)
    const entries: Buffer[] = []
    const arrays = new Map<number, number[]>()
    for (let i = 0; i < count; i++) {
      const at = ifd + 2 + i * 12
      const tag = u16(at)
      const type = u16(at + 2)
      const values = u32(at + 4)
      const isBinary = tag === TIFF_JPEG_TABLES || tag === TIFF_PROFILE
      if (!TIFF_KEPT.has(tag) || type === TIFF_ASCII || (type === TIFF_UNDEFINED && !isBinary)) continue
      const size = (TIFF_TYPE_SIZE[type] ?? 0) * values
      const start = size > 4 ? u32(at + 8) : at + 8
      if (size === 0 || start + size > b.length) throw new CannotCleanError('Damaged TIFF.')
      const entry = Buffer.from(b.subarray(at, at + 12))
      if (size < 4) entry.fill(0, 8 + size)
      if (tag === TIFF_PROFILE) {
        const profile = cleanIccProfile(b.subarray(start, start + size))
        if (!profile) continue
        profile.copy(out, start)
        used = Math.max(used, start + size)
      } else if (size > 4) keep(start, size)
      if (tag === TIFF_JPEG_TABLES) blankJpegTexts(out, start, size)
      if (type === 3 || type === 4) arrays.set(tag, Array.from({ length: values }, (_, v) => (type === 3 ? u16(start + v * 2) : u32(start + v * 4))))
      entries.push(entry)
    }
    if (arrays.get(259)?.[0] === OLD_JPEG_COMPRESSION) throw new CannotCleanError('Unusual TIFF.')
    const offsets = arrays.get(273) ?? arrays.get(324)
    const lengths = arrays.has(273) ? arrays.get(279) : arrays.get(325)
    if (!offsets || !lengths || offsets.length !== lengths.length) throw new CannotCleanError('Unusual TIFF.')
    offsets.forEach((offset, i) => {
      if (offset + lengths[i] > b.length) throw new CannotCleanError('The picture is cut off or damaged.')
      keep(offset, lengths[i])
      if (arrays.get(259)?.[0] === JPEG_COMPRESSION) blankJpegTexts(out, offset, lengths[i])
    })

    // The shorter table goes where the old one was; the freed bytes after it stay zero.
    const next = u32(ifd + 2 + count * 12)
    const table = Buffer.concat([Buffer.alloc(2), ...entries, Buffer.alloc(4)])
    if (le) {
      table.writeUInt16LE(entries.length, 0)
      table.writeUInt32LE(next, table.length - 4)
    } else {
      table.writeUInt16BE(entries.length, 0)
      table.writeUInt32BE(next, table.length - 4)
    }
    table.copy(out, ifd)
    used = Math.max(used, ifd + table.length)
    ifd = next
  }
  if (seen.size === 0) throw new CannotCleanError('Damaged TIFF.')
  return out.subarray(0, used)
}

// BMP -------------------------------------------------------------------------

const BMP_INFO_HEADERS = new Set([12, 40, 52, 56, 64, 108, 124])

/** A BMP has no text fields; this drops what can hide around the picture: reserved bytes, gaps, a linked profile, a tail. */
function cleanBmp(b: Buffer): Buffer {
  const dataAt = b.readUInt32LE(10)
  const header = b.readUInt32LE(14)
  if (!BMP_INFO_HEADERS.has(header)) throw new CannotCleanError('Unusual BMP.')
  const old = header === 12
  const width = old ? b.readUInt16LE(18) : b.readInt32LE(18)
  const height = Math.abs(old ? b.readInt16LE(20) : b.readInt32LE(22))
  const bits = b.readUInt16LE(old ? 24 : 28)
  const compression = old ? 0 : b.readUInt32LE(30)
  const packed = compression === 0 || compression === 3 || compression === 6
  const dataSize = packed ? Math.floor((width * bits + 31) / 32) * 4 * height : b.readUInt32LE(34)
  const colours = (old ? 0 : b.readUInt32LE(46)) || (bits <= 8 ? 1 << bits : 0)
  const masks = header === 40 && compression === 3 ? 12 : header === 40 && compression === 6 ? 16 : 0
  const tablesEnd = 14 + header + masks + colours * (old ? 3 : 4)
  if (width <= 0 || dataSize <= 0 || dataAt < 14 + header || dataAt + dataSize > b.length) throw new CannotCleanError('Damaged BMP.')
  const out = Buffer.alloc(dataAt + dataSize)
  b.copy(out, 0, 0, Math.min(tablesEnd, dataAt))
  b.copy(out, dataAt, dataAt, dataAt + dataSize)
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(0, 6)
  if (header === 124 && ['KNIL', 'DEBM'].includes(b.toString('latin1', 70, 74))) {
    // An embedded or linked colour profile (a file path): plain sRGB instead.
    out.write('BGRs', 70, 'latin1')
    out.fill(0, 126, 134)
  }
  return out
}
