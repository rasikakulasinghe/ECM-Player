import { describe, expect, it } from 'vitest'
import { decodeJpegLosslessFrame, decodeRleFrame, jpegPrecision, unsupportedSyntaxMessage, markRgbJpeg } from './dicomCodecs'

/** PackBits with literal runs only, plus one replicate run where three bytes repeat. */
function packBits(bytes: number[]): number[] {
  const out: number[] = []
  let i = 0
  while (i < bytes.length) {
    if (i + 2 < bytes.length && bytes[i] === bytes[i + 1] && bytes[i] === bytes[i + 2]) {
      let n = 3
      while (i + n < bytes.length && n < 128 && bytes[i + n] === bytes[i]) n++
      out.push((1 - n) & 0xff, bytes[i])
      i += n
    } else {
      out.push(0, bytes[i])
      i++
    }
  }
  return out
}

function rleFrame(planes: number[][]): Uint8Array {
  const encoded = planes.map(packBits)
  const header = new Uint8Array(64)
  const view = new DataView(header.buffer)
  view.setUint32(0, planes.length, true)
  let offset = 64
  encoded.forEach((seg, i) => {
    view.setUint32(4 + i * 4, offset, true)
    offset += seg.length
  })
  return Uint8Array.from([...header, ...encoded.flat()])
}

describe('decodeRleFrame (D10)', () => {
  it('decodes 8-bit grey', () => {
    const pixels = [5, 5, 5, 5, 1, 2, 3, 200]
    expect([...decodeRleFrame(rleFrame([pixels]), 8, 1, 1)]).toEqual(pixels)
  })
  it('decodes 16-bit grey (high byte segment first) to little-endian', () => {
    const values = [0x0102, 0x0fff, 0x0fff, 0x0fff, 0]
    const frame = rleFrame([values.map((v) => v >> 8), values.map((v) => v & 0xff)])
    const out = decodeRleFrame(frame, 5, 1, 2)
    expect(Array.from({ length: 5 }, (_, i) => out[i * 2] | (out[i * 2 + 1] << 8))).toEqual(values)
  })
  it('interleaves RGB planes', () => {
    const frame = rleFrame([
      [1, 2],
      [3, 4],
      [5, 6]
    ])
    expect([...decodeRleFrame(frame, 2, 3, 1)]).toEqual([1, 3, 5, 2, 4, 6])
  })
  it('refuses a segment count that does not match', () => {
    expect(() => decodeRleFrame(rleFrame([[1]]), 1, 3, 1)).toThrow(/segments/)
  })
})

/**
 * A minimal lossless JPEG encoder (one scan, a 5-bit code per category) to check the decoder against.
 * `restartRows` puts an RSTn marker after every that many lines.
 */
function encodeLossless(samples: number[], width: number, height: number, nc: number, precision: number, predictor: number, restartRows = 0): Uint8Array {
  const bytes: number[] = [0xff, 0xd8]
  const segment = (marker: number, body: number[]): void => {
    bytes.push(0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body)
  }
  const comps = Array.from({ length: nc }, (_, c) => [c + 1, 0x11, 0])
  segment(0xc3, [precision, height >> 8, height & 0xff, width >> 8, width & 0xff, nc, ...comps.flat()])
  const counts = new Array(16).fill(0)
  counts[4] = 17
  segment(0xc4, [0x00, ...counts, ...Array.from({ length: 17 }, (_, i) => i)])
  if (restartRows) segment(0xdd, [(restartRows * width) >> 8, (restartRows * width) & 0xff])
  segment(0xda, [nc, ...Array.from({ length: nc }, (_, c) => [c + 1, 0x00]).flat(), predictor, 0, 0])

  let acc = 0
  let n = 0
  const emitted: number[] = []
  const put = (value: number, bits: number): void => {
    for (let b = bits - 1; b >= 0; b--) {
      acc = (acc << 1) | ((value >> b) & 1)
      if (++n === 8) {
        emitted.push(acc)
        if (acc === 0xff) emitted.push(0)
        acc = 0
        n = 0
      }
    }
  }
  const at = (x: number, y: number, c: number): number => samples[(y * width + x) * nc + c]
  for (let y = 0; y < height; y++) {
    const firstLine = restartRows ? y % restartRows === 0 : y === 0
    if (firstLine && y > 0) {
      if (n > 0) put((1 << (8 - n)) - 1, 8 - n)
      emitted.push(0xff, 0xd0 + ((y / restartRows - 1) % 8))
    }
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < nc; c++) {
        let pred: number
        if (x === 0 && firstLine) pred = 1 << (precision - 1)
        else if (firstLine) pred = at(x - 1, y, c)
        else if (x === 0) pred = at(x, y - 1, c)
        else if (predictor === 1) pred = at(x - 1, y, c)
        else pred = (at(x - 1, y, c) + at(x, y - 1, c)) >> 1
        let diff = (at(x, y, c) - pred) & 0xffff
        if (diff >= 0x8000) diff -= 0x10000
        if (diff === -0x8000) diff = 0x8000
        const s = diff === 0x8000 ? 16 : diff === 0 ? 0 : 32 - Math.clz32(Math.abs(diff))
        put(s, 5)
        if (s > 0 && s < 16) put(diff > 0 ? diff : diff + (1 << s) - 1, s)
      }
    }
  }
  if (n > 0) put(0xff, 8 - n)
  bytes.push(...emitted, 0xff, 0xd9)
  return Uint8Array.from(bytes)
}

describe('decodeJpegLosslessFrame (D10)', () => {
  const read16 = (out: Uint8Array): number[] => Array.from({ length: out.length / 2 }, (_, i) => out[i * 2] | (out[i * 2 + 1] << 8))
  it('decodes 12-bit grey with predictor 1 (SV1)', () => {
    const width = 5
    const height = 4
    const samples = Array.from({ length: width * height }, (_, i) => (i * 397 + 11) % 4096)
    const decoded = decodeJpegLosslessFrame(encodeLossless(samples, width, height, 1, 12, 1), 2)
    expect(decoded).toMatchObject({ width, height, components: 1, precision: 12 })
    expect(read16(decoded.samples)).toEqual(samples)
  })
  it('decodes 8-bit RGB with predictor 7', () => {
    const width = 3
    const height = 3
    const samples = Array.from({ length: width * height * 3 }, (_, i) => (i * 53) % 256)
    const decoded = decodeJpegLosslessFrame(encodeLossless(samples, width, height, 3, 8, 7), 1)
    expect([...decoded.samples]).toEqual(samples)
  })
  it('handles the 0xFF byte stuffing and the full 16-bit difference', () => {
    const samples = [0, 65535, 0, 65535, 32768, 1]
    const decoded = decodeJpegLosslessFrame(encodeLossless(samples, 3, 2, 1, 16, 1), 2)
    expect(read16(decoded.samples)).toEqual(samples)
  })
  describe('damaged streams (N31)', () => {
    const width = 6
    const height = 20
    const samples = Array.from({ length: width * height }, (_, i) => (i * 397 + 11) % 4096)
    const plain = encodeLossless(samples, width, height, 1, 12, 1)
    // Ten intervals, so the marker number wraps round from 7 to 0.
    const restarting = encodeLossless(samples, width, height, 1, 12, 1, 2)
    const markers = (data: Uint8Array): number[] => [...data.keys()].filter((i) => data[i] === 0xff && data[i + 1] >= 0xd0 && data[i + 1] <= 0xd7)
    const without = (data: Uint8Array, from: number, to: number): Uint8Array => Uint8Array.from([...data.subarray(0, from), ...data.subarray(to)])
    const decode = (data: Uint8Array): number[] => read16(decodeJpegLosslessFrame(data, 2).samples)

    it('decodes a complete stream, with or without restart markers or its end marker', () => {
      expect(markers(restarting)).toHaveLength(9)
      expect(decode(restarting)).toEqual(samples)
      expect(decode(plain.subarray(0, plain.length - 2))).toEqual(samples)
    })
    it('refuses a stream cut short anywhere in its data, with or without an end marker', () => {
      for (const cut of [3, 4, 40, 100]) {
        const short = plain.subarray(0, plain.length - cut)
        expect(() => decode(short)).toThrow(/ends before the frame is complete/)
        expect(() => decode(Uint8Array.from([...short, 0xff, 0xd9]))).toThrow(/ends before the frame is complete/)
      }
    })
    it('refuses a marker inside the data', () => {
      const at = plain.length - 60
      expect(() => decode(Uint8Array.from([...plain.subarray(0, at), 0xff, 0xd0, ...plain.subarray(at)]))).toThrow(/ends before the frame is complete/)
    })
    it('refuses a missing restart interval, or one cut short', () => {
      const [first, second, third] = markers(restarting)
      expect(() => decode(without(restarting, second, third))).toThrow(/ends before the frame is complete/)
      expect(() => decode(without(restarting, first + 4, second))).toThrow(/ends before the frame is complete/)
    })
    it('refuses a Huffman table cut short', () => {
      const table = plain.findIndex((b, i) => b === 0xff && plain[i + 1] === 0xc4)
      const damaged = Uint8Array.from(plain)
      damaged[table + 3] -= 4
      expect(() => decode(damaged)).toThrow(/Damaged/)
    })
  })
  it('refuses samples wider than the file says (N37)', () => {
    const wide = encodeLossless([0, 4095, 1, 2], 2, 2, 1, 12, 1)
    expect(() => decodeJpegLosslessFrame(wide, 1)).toThrow(/more bits/)
    expect(() => decodeJpegLosslessFrame(wide, 2)).not.toThrow()
  })
  it('refuses baseline JPEG', () => {
    expect(() => decodeJpegLosslessFrame(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 2, 0xff, 0xd9]), 1)).toThrow(/process 14/)
  })
})

describe('jpegPrecision (N37)', () => {
  /** A stream up to its scan: an APP0 segment holding what looks like a frame header, then `sof`. */
  const jpeg = (sof: number, precision: number): Uint8Array =>
    Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 6, 0xff, 0xc0, 0, 99, 0xff, 0xc4, 0, 3, 0, 0xff, 0xff, sof, 0, 11, precision, 0, 1, 0, 1, 1, 1, 0x11, 0, 0xff, 0xda, 0, 2])
  it('reads the frame header of baseline, extended and lossless JPEG', () => {
    expect(jpegPrecision(jpeg(0xc0, 8))).toBe(8)
    expect(jpegPrecision(jpeg(0xc1, 12))).toBe(12)
    expect(jpegPrecision(encodeLossless([0, 1, 2, 3], 2, 2, 1, 16, 1))).toBe(16)
  })
  it('refuses a stream without one', () => {
    expect(() => jpegPrecision(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xc0, 0, 11, 8]))).toThrow(/no frame header/)
    expect(() => jpegPrecision(jpeg(0xc0, 8).subarray(0, 18))).toThrow(/no frame header/)
    expect(() => jpegPrecision(Uint8Array.from([1, 2, 3, 4]))).toThrow('Not a JPEG stream')
  })
})

describe('unsupportedSyntaxMessage (D10)', () => {
  it('names the syntax', () => {
    expect(unsupportedSyntaxMessage('1.2.840.10008.1.2.4.90')).toMatch(/JPEG 2000 Lossless \(1\.2\.840\.10008\.1\.2\.4\.90\)/)
    expect(unsupportedSyntaxMessage('1.2.3')).toMatch(/transfer syntax 1\.2\.3/)
  })
})

describe('markRgbJpeg (N40)', () => {
  const sof = (sampling: number[]): number[] => [0xff, 0xc0, 0, 8 + sampling.length * 3, 8, 0, 16, 0, 16, sampling.length, ...sampling.flatMap((s, i) => [i + 1, s, 0])]
  const jpeg = (...segments: number[][]): Uint8Array => Uint8Array.from([0xff, 0xd8, ...segments.flat(), 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])
  const app = (marker: number): number[] => [0xff, marker, 0, 4, 1, 2]
  it('says RGB where the JPEG says nothing', () => {
    const plain = jpeg(app(0xfe), sof([0x11, 0x11, 0x11]))
    const marked = markRgbJpeg(plain)
    expect([...marked.subarray(0, 9)]).toEqual([0xff, 0xd8, 0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f])
    expect([...marked.subarray(18)]).toEqual([...plain.subarray(2)])
  })
  it('leaves one that says what it holds, has smaller colour parts, is grey, or is cut off', () => {
    for (const bytes of [jpeg(app(0xe0), sof([0x11, 0x11, 0x11])), jpeg(app(0xee), sof([0x11, 0x11, 0x11])), jpeg(sof([0x22, 0x11, 0x11])), jpeg(sof([0x11])), jpeg(), Uint8Array.from([0xff, 0xd8, 0xff])]) {
      expect(markRgbJpeg(bytes)).toBe(bytes)
    }
  })
})
