import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decodeSeries } from './dicom'
import { TS_RLE_LOSSLESS, decodeRleFrame } from './dicomCodecs'

// The real `decodeSeries` on small files made here; only ffmpeg.ts, which needs Electron, is replaced. It
// records what would be encoded.
const seen = vi.hoisted(() => ({ cache: '', raw: null as Buffer | null, jpegs: [] as Buffer[], args: [] as unknown[] }))
vi.mock('./ffmpeg', () => ({
  cacheDir: () => seen.cache,
  encodeRawVideo: async (path: string, ...args: unknown[]) => {
    seen.raw = readFileSync(path)
    seen.args = args
  },
  encodeJpegSequence: async (dir: string, ...args: unknown[]) => {
    seen.jpegs = readdirSync(dir).sort().map((name) => readFileSync(join(dir, name)))
    seen.args = args
  }
}))

const EXPLICIT = '1.2.840.10008.1.2.1'
const JPEG = '1.2.840.10008.1.2.4.50'
const u16 = (n: number): Buffer => Buffer.from([n & 255, n >> 8])
const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
function element(group: number, tag: number, vr: string, value: Buffer | string): Buffer {
  let data = Buffer.from(value as string, 'latin1')
  if (data.length % 2) data = Buffer.concat([data, Buffer.from([vr === 'UI' ? 0 : 0x20])])
  const head = Buffer.concat([u16(group), u16(tag), Buffer.from(vr)])
  return vr === 'OW' ? Buffer.concat([head, u16(0), u32(data.length), data]) : Buffer.concat([head, u16(data.length), data])
}
const item = (data: Buffer): Buffer => Buffer.concat([u16(0xfffe), u16(0xe000), u32(data.length), data])
/** Encapsulated Pixel Data: the offset table (empty for none), then the fragments. */
const encapsulated = (offsets: number[], fragments: Buffer[]): Buffer =>
  Buffer.concat([u16(0x7fe0), u16(0x10), Buffer.from('OB'), u16(0), u32(0xffffffff), item(Buffer.concat(offsets.map(u32))), ...fragments.map(item), u16(0xfffe), u16(0xe0dd), u32(0)])

interface Made {
  syntax?: string
  rows?: number
  photometric?: string
  frames?: number
  pixels?: Buffer
  data?: Buffer
  window?: [string, string]
}
let dir = ''
let made = 0
function dicom({ syntax = EXPLICIT, rows = 2, photometric = 'MONOCHROME2', frames = 1, pixels = Buffer.from([1, 2, 3, 4]), data, window }: Made = {}): string {
  const path = join(dir, `IM${made++}`)
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.alloc(128),
      Buffer.from('DICM'),
      element(2, 0x10, 'UI', syntax),
      element(0x20, 0x0e, 'UI', '1.2.3'),
      element(0x28, 0x02, 'US', u16(photometric === 'RGB' ? 3 : 1)),
      element(0x28, 0x04, 'CS', photometric),
      element(0x28, 0x08, 'IS', String(frames)),
      element(0x28, 0x10, 'US', u16(rows)),
      element(0x28, 0x11, 'US', u16(2)),
      element(0x28, 0x0100, 'US', u16(8)),
      ...(window ? [element(0x28, 0x1050, 'DS', window[0]), element(0x28, 0x1051, 'DS', window[1])] : []),
      data ?? element(0x7fe0, 0x10, 'OW', pixels)
    ])
  )
  return path
}
const decode = (files: string[], lossless = false): ReturnType<typeof decodeSeries> => decodeSeries({ key: 's', files }, join(dir, 'out.mp4'), undefined, lossless)
/** One RLE frame of four grey pixels, all literal. */
const rle = (pixels: number[]): Buffer => {
  const header = Buffer.alloc(64)
  header.writeUInt32LE(1, 0)
  header.writeUInt32LE(64, 4)
  return Buffer.concat([header, Buffer.from([pixels.length - 1, ...pixels, 0])])
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ecm-decode-'))
  seen.cache = join(dir, 'cache')
  mkdirSync(seen.cache)
  Object.assign(seen, { raw: null, jpegs: [], args: [] })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('decodeSeries (NT11)', () => {
  it('joins the frames of a series and leaves no work files', async () => {
    expect(await decode([dicom(), dicom({ frames: 2, pixels: Buffer.from([5, 6, 7, 8, 9, 10, 11, 12, 99, 99]) })])).toEqual({ path: join(dir, 'out.mp4') })
    expect([...seen.raw!]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(readdirSync(seen.cache)).toEqual([])
  })
  it('refuses mixed sizes, colour models and encodings, and short data', async () => {
    const cases: [Made, RegExp][] = [
      [{ rows: 1 }, /mixes frame sizes/],
      [{ photometric: 'MONOCHROME1' }, /mixes colour models/],
      [{ syntax: TS_RLE_LOSSLESS }, /mixes transfer syntaxes/],
      [{ frames: 2 }, /less pixel data/]
    ]
    for (const [other, message] of cases) expect(await decode([dicom(), dicom(other)])).toEqual({ error: expect.stringMatching(message) })
  })
  it("shows the first file's window for the whole series, and keeps every value in the archive (N38)", async () => {
    const files = [dicom({ window: ['100', '51'] }), dicom({ window: ['30', '11'] })]
    expect(await decode(files)).toHaveProperty('path')
    expect(seen.args[6]).toMatch(/^geq=.*-\(74\.5\)\)\/\(50\)\*255/)
    // A clip of the series, its first file left out, looks the same.
    await decodeSeries({ key: 's', files: files.slice(1), windowFile: files[0] }, join(dir, 'out.mp4'))
    expect(seen.args[6]).toMatch(/\(74\.5\)/)
    expect(await decode(files, true)).toHaveProperty('path')
    expect(seen.args[6]).toBeNull()
  })
})

describe('frames of compressed data (NT12)', () => {
  const a = rle([1, 2, 3, 4])
  const b = rle([5, 6, 7, 8])
  it('are cut by the offset table, also across fragments', async () => {
    const fragments = [a.subarray(0, 66), a.subarray(66), b.subarray(0, 66), b.subarray(66)]
    const second = fragments[0].length + fragments[1].length + 16
    expect(await decode([dicom({ syntax: TS_RLE_LOSSLESS, frames: 2, data: encapsulated([0, second], fragments) })])).toHaveProperty('path')
    expect([...seen.raw!]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })
  it('are cut one per fragment without a table, and refused when that cannot be told', async () => {
    expect(await decode([dicom({ syntax: TS_RLE_LOSSLESS, frames: 2, data: encapsulated([], [a, b]) })])).toHaveProperty('path')
    expect([...seen.raw!]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const unclear = dicom({ syntax: TS_RLE_LOSSLESS, frames: 2, data: encapsulated([], [a, b.subarray(0, 66), b.subarray(66)]) })
    expect(await decode([unclear])).toEqual({ error: expect.stringMatching(/cannot be told apart/) })
  })
  it('of JPEG are cut at the end of each picture; RGB is said in the picture itself (N40)', async () => {
    const jpeg = (n: number): Buffer =>
      Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 2, 0, 2, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xda, 0, 2, n, n, n, 0xff, 0xd9])
    const data = encapsulated([], [jpeg(1), jpeg(2).subarray(0, 20), jpeg(2).subarray(20)])
    expect(await decode([dicom({ syntax: JPEG, photometric: 'RGB', frames: 2, data })])).toHaveProperty('path')
    expect(seen.jpegs.map((j) => j.at(-3))).toEqual([1, 2])
    expect(seen.jpegs.every((j) => j.includes('Adobe'))).toBe(true)
  })
})

describe('damaged RLE frames (NT14)', () => {
  it('are refused when cut off or pointing outside', async () => {
    const good = rle([1, 2, 3, 4])
    expect([...decodeRleFrame(good, 4, 1, 1)]).toEqual([1, 2, 3, 4])
    expect(() => decodeRleFrame(good.subarray(0, 67), 4, 1, 1)).toThrow()
    expect(() => decodeRleFrame(good.subarray(0, 40), 4, 1, 1)).toThrow()
    const outside = Buffer.from(good)
    outside.writeUInt32LE(5000, 4)
    expect(() => decodeRleFrame(outside, 4, 1, 1)).toThrow()
    expect(await decode([dicom({ syntax: TS_RLE_LOSSLESS, data: encapsulated([], [outside]) })])).toHaveProperty('error')
  })
})
