// Electron-free decoders for the compressed DICOM transfer syntaxes the Converter reads without
// ffmpeg (D10): RLE Lossless and JPEG Lossless (process 14, first-order prediction). Both give a frame's
// samples interleaved (R1G1B1R2...), little-endian, `bytesPerSample` bytes each -- what the
// uncompressed path hands to ffmpeg.

export const TS_RLE_LOSSLESS = '1.2.840.10008.1.2.5'
export const TS_JPEG_LOSSLESS_SV1 = '1.2.840.10008.1.2.4.70'

const UNSUPPORTED_NAMES: Record<string, string> = {
  '1.2.840.10008.1.2.1.99': 'Deflated Explicit VR Little Endian',
  '1.2.840.10008.1.2.2': 'Explicit VR Big Endian',
  '1.2.840.10008.1.2.4.57': 'JPEG Lossless (process 14, any predictor)',
  '1.2.840.10008.1.2.4.80': 'JPEG-LS Lossless',
  '1.2.840.10008.1.2.4.81': 'JPEG-LS Near-Lossless',
  '1.2.840.10008.1.2.4.90': 'JPEG 2000 Lossless',
  '1.2.840.10008.1.2.4.91': 'JPEG 2000',
  '1.2.840.10008.1.2.4.100': 'MPEG-2',
  '1.2.840.10008.1.2.4.101': 'MPEG-2 High Level',
  '1.2.840.10008.1.2.4.102': 'MPEG-4 AVC/H.264',
  '1.2.840.10008.1.2.4.103': 'MPEG-4 AVC/H.264 BD',
  '1.2.840.10008.1.2.4.107': 'HEVC/H.265',
  '1.2.840.10008.1.2.4.108': 'HEVC/H.265 Main 10'
}

/** The message for a transfer syntax the Converter can't decode, naming it (D10). */
export function unsupportedSyntaxMessage(uid: string): string {
  const name = UNSUPPORTED_NAMES[uid.trim()]
  return `This series is stored as ${name ? `${name} (${uid})` : `transfer syntax ${uid}`}, which the Converter can't decode.`
}

/**
 * RLE Lossless (DICOM PS3.5 Annex G): a 64-byte header of up to 15 segment offsets, each segment one
 * byte plane PackBits-coded -- for each sample, its most significant byte first.
 */
export function decodeRleFrame(frame: Uint8Array, pixels: number, samplesPerPixel: number, bytesPerSample: number): Uint8Array {
  if (frame.length < 64) throw new Error('RLE frame is shorter than its header.')
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength)
  const segments = view.getUint32(0, true)
  const wanted = samplesPerPixel * bytesPerSample
  if (segments !== wanted) throw new Error(`RLE frame has ${segments} segments, expected ${wanted}.`)
  const out = new Uint8Array(pixels * wanted)
  for (let seg = 0; seg < segments; seg++) {
    const start = view.getUint32(4 + seg * 4, true)
    const end = seg + 1 < segments ? view.getUint32(8 + seg * 4, true) : frame.length
    if (start < 64 || start > frame.length || end > frame.length || end < start) throw new Error('RLE segment offsets are out of range.')
    const sample = Math.floor(seg / bytesPerSample)
    // Segment 0 of a sample is its most significant byte; the output is little-endian.
    const byte = bytesPerSample - 1 - (seg % bytesPerSample)
    const stride = wanted
    let o = sample * bytesPerSample + byte
    let written = 0
    let i = start
    while (i < end && written < pixels) {
      const n = (frame[i++] << 24) >> 24
      if (n >= 0) {
        for (let k = 0; k <= n && i < end && written < pixels; k++, written++, o += stride) out[o] = frame[i++]
      } else if (n !== -128) {
        const value = frame[i++]
        for (let k = 0; k < 1 - n && written < pixels; k++, written++, o += stride) out[o] = value
      }
    }
    if (written < pixels) throw new Error('RLE segment ends before the frame is complete.')
  }
  return out
}

interface HuffmanTable {
  maxcode: Int32Array
  valptr: Int32Array
  mincode: Int32Array
  values: Uint8Array
}

function buildHuffman(counts: Uint8Array, values: Uint8Array): HuffmanTable {
  const maxcode = new Int32Array(18).fill(-1)
  const valptr = new Int32Array(17)
  const mincode = new Int32Array(17)
  let code = 0
  let k = 0
  for (let len = 1; len <= 16; len++) {
    const n = counts[len - 1]
    if (n) {
      valptr[len] = k
      mincode[len] = code
      code += n
      k += n
      maxcode[len] = code - 1
    }
    code <<= 1
  }
  maxcode[17] = 0x7fffffff
  return { maxcode, valptr, mincode, values }
}

/**
 * Bits per sample of a JPEG frame of any process, from its frame header (SOFn). A frame wider than the
 * DICOM file's Bits Allocated must not be converted (N37), and ffmpeg gives no warning about it. Throws
 * when there is no frame header: such a frame holds no picture.
 */
export function jpegPrecision(data: Uint8Array): number {
  if (data[0] !== 0xff || data[1] !== 0xd8) throw new Error('Not a JPEG stream.')
  let pos = 2
  for (;;) {
    while (pos < data.length && data[pos] !== 0xff) pos++
    while (pos < data.length && data[pos] === 0xff) pos++
    const marker = data[pos++]
    // The scan, the end marker or the end of the data, before any frame header.
    if (pos + 2 >= data.length || marker === 0xda || marker === 0xd9) throw new Error('JPEG stream has no frame header.')
    // SOF0 to SOF15, without DHT, JPG and DAC, which share the range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return data[pos + 2]
    pos += (data[pos] << 8) | data[pos + 1]
  }
}

/** An Adobe marker that says the three components are R, G and B. */
const ADOBE_RGB = Uint8Array.from([0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 0])

/**
 * A baseline JPEG that its DICOM file calls RGB, with that said in the JPEG too: without it ffmpeg takes
 * the components for YCbCr and the colours come out wrong (N40). Left alone when the JPEG itself says what
 * it holds (a JFIF or Adobe marker), or stores some components smaller, which only YCbCr does.
 */
export function markRgbJpeg(jpeg: Uint8Array): Uint8Array {
  let pos = 2
  while (pos + 4 < jpeg.length) {
    if (jpeg[pos] !== 0xff) return jpeg
    const marker = jpeg[pos + 1]
    if (marker === 0xff) {
      pos++
      continue
    }
    if (marker === 0xe0 || marker === 0xee || marker === 0xda || marker === 0xd9) return jpeg
    if (marker >= 0xc0 && marker <= 0xc3) {
      const sampling = [0, 1, 2].map((i) => jpeg[pos + 11 + i * 3])
      if (jpeg[pos + 9] !== 3 || sampling.some((s) => s !== sampling[0])) return jpeg
      const out = new Uint8Array(jpeg.length + ADOBE_RGB.length)
      out.set(jpeg.subarray(0, 2))
      out.set(ADOBE_RGB, 2)
      out.set(jpeg.subarray(2), 2 + ADOBE_RGB.length)
      return out
    }
    pos += 2 + ((jpeg[pos + 2] << 8) | jpeg[pos + 3])
  }
  return jpeg
}

/**
 * JPEG Lossless, Huffman coded (ITU T.81 process 14, as DICOM uses it): one frame, 1 to 4 components
 * sampled 1x1, any of the seven predictors, restart intervals and a point transform.
 */
export function decodeJpegLosslessFrame(data: Uint8Array, bytesPerSample: number): { width: number; height: number; components: number; precision: number; samples: Uint8Array } {
  let pos = 0
  const u16 = (at: number): number => (data[at] << 8) | data[at + 1]
  if (u16(0) !== 0xffd8) throw new Error('Not a JPEG stream.')
  pos = 2
  const tables: (HuffmanTable | undefined)[] = []
  let width = 0
  let height = 0
  let precision = 0
  let frameComponents: number[] = []
  let restartInterval = 0
  for (;;) {
    while (pos < data.length && data[pos] !== 0xff) pos++
    while (pos < data.length && data[pos] === 0xff) pos++
    if (pos >= data.length) throw new Error('JPEG stream ends before its scan.')
    const marker = 0xff00 | data[pos++]
    if (marker === 0xffd9) throw new Error('JPEG stream has no scan.')
    const length = u16(pos)
    const segment = pos + 2
    const next = pos + length
    if (marker === 0xffc3) {
      precision = data[segment]
      // Samples wider than the DICOM file says would lose their upper bits (N37).
      if (precision > bytesPerSample * 8) throw new Error('Its samples have more bits than the file says.')
      height = u16(segment + 1)
      width = u16(segment + 3)
      const count = data[segment + 5]
      frameComponents = []
      for (let c = 0; c < count; c++) {
        const at = segment + 6 + c * 3
        if (data[at + 1] !== 0x11) throw new Error('Subsampled lossless JPEG is not supported.')
        frameComponents.push(data[at])
      }
    } else if (marker >= 0xffc0 && marker <= 0xffcf && marker !== 0xffc4 && marker !== 0xffc8 && marker !== 0xffcc) {
      throw new Error('Only Huffman-coded lossless JPEG (process 14) is supported.')
    } else if (marker === 0xffc4) {
      let at = segment
      while (at < next) {
        const id = data[at] & 0x0f
        const counts = data.subarray(at + 1, at + 17)
        const total = counts.reduce((a, b) => a + b, 0)
        if (at + 17 + total > Math.min(next, data.length)) throw new Error('Damaged lossless JPEG data.')
        tables[id] = buildHuffman(counts, data.slice(at + 17, at + 17 + total))
        at += 17 + total
      }
    } else if (marker === 0xffdd) {
      restartInterval = u16(segment)
    } else if (marker === 0xffda) {
      if (!width || !height || !frameComponents.length) throw new Error('JPEG scan before its frame header.')
      const count = data[segment]
      if (count !== frameComponents.length) throw new Error('Lossless JPEG with more than one scan is not supported.')
      const scanTables: HuffmanTable[] = []
      for (let c = 0; c < count; c++) {
        const table = tables[data[segment + 2 + c * 2] >> 4]
        if (!table) throw new Error('JPEG scan names a missing Huffman table.')
        scanTables.push(table)
      }
      const at = segment + 1 + count * 2
      const predictor = data[at]
      const pointTransform = data[at + 2] & 0x0f
      if (predictor < 1 || predictor > 7) throw new Error(`Unsupported lossless JPEG predictor ${predictor}.`)
      const samples = decodeScan(data, next, { width, height, precision, predictor, pointTransform, restartInterval, tables: scanTables, bytesPerSample })
      return { width, height, components: count, precision, samples }
    }
    pos = next
  }
}

function decodeScan(
  data: Uint8Array,
  start: number,
  scan: { width: number; height: number; precision: number; predictor: number; pointTransform: number; restartInterval: number; tables: HuffmanTable[]; bytesPerSample: number }
): Uint8Array {
  const { width, height, precision, predictor, pointTransform: pt, restartInterval, tables, bytesPerSample } = scan
  const nc = tables.length
  const out = new Uint8Array(width * height * nc * bytesPerSample)
  // Decoded rows, before the point transform; kept as numbers for prediction.
  let previous = new Int32Array(width * nc)
  let current = new Int32Array(width * nc)
  const mask = (1 << precision) - 1
  const initial = 1 << (precision - pt - 1)

  let pos = start
  let bitBuffer = 0
  let bitCount = 0
  const readBit = (): number => {
    if (bitCount === 0) {
      // A complete frame never needs a bit past the end or past a marker: a frame that does was cut short,
      // and reading on would invent the rest of the picture (N31).
      if (pos >= data.length) throw new Error('Its data ends before the frame is complete.')
      const byte = data[pos++]
      if (byte === 0xff) {
        // 0xFF00 is a stuffed 0xFF; anything else is a marker.
        if (data[pos] !== 0) throw new Error('Its data ends before the frame is complete.')
        pos++
      }
      bitBuffer = byte
      bitCount = 8
    }
    bitCount--
    return (bitBuffer >> bitCount) & 1
  }
  const receive = (n: number): number => {
    let v = 0
    for (let i = 0; i < n; i++) v = (v << 1) | readBit()
    return v
  }
  const decodeHuffman = (t: HuffmanTable): number => {
    let code = readBit()
    let len = 1
    while (len <= 16 && code > t.maxcode[len]) {
      code = (code << 1) | readBit()
      len++
    }
    if (len > 16) throw new Error('Damaged lossless JPEG data.')
    const category = t.values[t.valptr[len] + code - t.mincode[len]]
    if (category === undefined || category > 16) throw new Error('Damaged lossless JPEG data.')
    return category
  }
  let restarts = 0
  const restart = (): void => {
    bitCount = 0
    // On to the next marker, which must be the next RSTn: any other means part of the data is missing (N31).
    while (pos + 1 < data.length && !(data[pos] === 0xff && data[pos + 1] !== 0 && data[pos + 1] !== 0xff)) pos++
    if (data[pos + 1] !== 0xd0 + (restarts % 8)) throw new Error('Its data ends before the frame is complete.')
    restarts++
    pos += 2
  }

  let mcusLeft = restartInterval
  // T.81 H.1.2.1: the first sample of the scan, and of each restart interval, is predicted from
  // 2^(P-Pt-1); the rest of that line from the left (Ra); the first sample of any other line from above (Rb).
  let firstOfInterval = true
  let intervalRow = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (restartInterval) {
        if (mcusLeft === 0) {
          restart()
          mcusLeft = restartInterval
          firstOfInterval = true
          intervalRow = y
        }
        mcusLeft--
      }
      for (let c = 0; c < nc; c++) {
        const s = decodeHuffman(tables[c])
        let diff = 0
        if (s === 16) diff = 32768
        else if (s > 0) {
          diff = receive(s)
          if (diff < 1 << (s - 1)) diff -= (1 << s) - 1
        }
        const i = x * nc + c
        let pred: number
        if (firstOfInterval) pred = initial
        else if (y === intervalRow) pred = current[i - nc]
        else if (x === 0) pred = previous[i]
        else {
          const ra = current[i - nc]
          const rb = previous[i]
          const rc = previous[i - nc]
          switch (predictor) {
            case 1:
              pred = ra
              break
            case 2:
              pred = rb
              break
            case 3:
              pred = rc
              break
            case 4:
              pred = ra + rb - rc
              break
            case 5:
              pred = ra + ((rb - rc) >> 1)
              break
            case 6:
              pred = rb + ((ra - rc) >> 1)
              break
            default:
              pred = (ra + rb) >> 1
          }
        }
        current[i] = (pred + diff) & 0xffff
        const value = (current[i] << pt) & mask
        const o = i * bytesPerSample + y * width * nc * bytesPerSample
        out[o] = value & 0xff
        if (bytesPerSample === 2) out[o + 1] = value >> 8
      }
      firstOfInterval = false
    }
    const swap = previous
    previous = current
    current = swap
  }
  return out
}
