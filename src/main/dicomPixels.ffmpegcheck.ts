import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegPathRaw from 'ffmpeg-static'
import ffprobe from 'ffprobe-static'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { markRgbJpeg } from './dicomCodecs'
import { planRawPixels, windowFilter, type PixelPlan, type PixelTags } from './dicomPixels'
import { convertArgs, framePattern, jpegSequenceArgs, quiet, rawEncodeArgs } from './ffmpegExec'

// Known DICOM pixel values through the bundled ffmpeg, with the arguments the app uses: the
// intermediate made from a series, then the Converter's output made from that intermediate.

const ffmpeg = ffmpegPathRaw as unknown as string

// Odd in both directions, which yuv420p H.264 cannot hold as it is.
const WIDTH = 17
const HEIGHT = 11
const FRAMES = 3
/** Lossy H.264 at the app's quality, on flat areas. */
const TOLERANCE = 4
/** Colour is stored at half size (4:2:0), so it strays a little further near the padding. */
const COLOUR_TOLERANCE = 16
/** The same for the last two columns and rows, which ring against the black padding. */
const EDGE_TOLERANCE = 24

let dir = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ecm-ffmpeg-check-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const run = (args: readonly string[]): void => {
  execFileSync(ffmpeg, [...args])
}

function size(path: string): { width: number; height: number } {
  const out = execFileSync(ffprobe.path, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', path])
  const { width, height } = JSON.parse(out.toString()).streams[0]
  return { width, height }
}

function decode(path: string, pixelFormat: string): Buffer {
  return execFileSync(ffmpeg, quiet(['-i', path, '-f', 'rawvideo', '-pix_fmt', pixelFormat, 'pipe:1']), { maxBuffer: 16 * 1024 * 1024 })
}

function planFor(tags: PixelTags): Extract<PixelPlan, { ok: true }> {
  const plan = planRawPixels(tags)
  if (!plan.ok) throw new Error(plan.error)
  return plan
}

/** Flat frames of one value each, with `channels` bytes or words per pixel. */
function flatFrames(values: number[][], bytesPerSample: 1 | 2): Buffer {
  const frames = values.map((pixel) => {
    const one = Buffer.alloc(pixel.length * bytesPerSample)
    pixel.forEach((v, i) => (bytesPerSample === 2 ? one.writeUInt16LE(v, i * 2) : one.writeUInt8(v, i)))
    return Buffer.concat(Array.from({ length: WIDTH * HEIGHT }, () => one))
  })
  return Buffer.concat(frames)
}

/**
 * Checks every source pixel of a decoded picture that may be padded on the right and bottom, except the
 * two columns and rows next to the padding: 4:2:0 H.264 shares colour there, so `expectEdgeKept` checks them.
 */
function expectPixels(decoded: Buffer, decodedWidth: number, decodedHeight: number, expected: number[][], tolerance: number): void {
  const channels = expected[0].length
  expect(decoded.length).toBe(decodedWidth * decodedHeight * channels * expected.length)
  let worst = 0
  const padded = decodedWidth > WIDTH
  for (let f = 0; f < expected.length; f++) {
    for (let y = 0; y < (padded ? HEIGHT - 2 : HEIGHT); y++) {
      for (let x = 0; x < (padded ? WIDTH - 2 : WIDTH); x++) {
        for (let c = 0; c < channels; c++) {
          const at = ((f * decodedHeight + y) * decodedWidth + x) * channels + c
          worst = Math.max(worst, Math.abs(decoded[at] - expected[f][c]))
        }
      }
    }
  }
  expect(worst).toBeLessThanOrEqual(tolerance)
}

/** The columns and rows next to the padding still carry the picture: neither cropped away nor painted over. */
function expectEdgeKept(path: string): void {
  const gray = decode(path, 'gray')
  const width = WIDTH + 1
  const frameSize = width * (HEIGHT + 1)
  let worst = 0
  for (let start = 0; start < gray.length; start += frameSize) {
    const reference = gray[start]
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (x >= WIDTH - 2 || y >= HEIGHT - 2) worst = Math.max(worst, Math.abs(gray[start + y * width + x] - reference))
      }
    }
  }
  expect(worst).toBeLessThanOrEqual(EDGE_TOLERANCE)
}

interface Case {
  name: string
  tags: PixelTags
  /** Source samples per frame. */
  source: number[][]
  bytesPerSample: 1 | 2
  /** What the lossless archive must hold, exactly. */
  stored: number[][]
  storedFormat: 'gray' | 'gray16le' | 'rgb24'
  /** What a viewer must see. */
  shown: number[][]
  shownFormat: 'gray' | 'rgb24'
}

const grays = [[40], [128], [220]]
const colours = [
  [200, 30, 60],
  [20, 180, 90],
  [60, 40, 210]
]

const CASES: Case[] = [
  {
    name: '8-bit MONOCHROME2',
    tags: { samplesPerPixel: 1, bitsAllocated: 8, photometric: 'MONOCHROME2' },
    source: grays,
    bytesPerSample: 1,
    stored: grays,
    storedFormat: 'gray',
    shown: grays,
    shownFormat: 'gray'
  },
  {
    name: '8-bit MONOCHROME1 (shown inverted)',
    tags: { samplesPerPixel: 1, bitsAllocated: 8, photometric: 'MONOCHROME1' },
    source: grays,
    bytesPerSample: 1,
    stored: [[215], [127], [35]],
    storedFormat: 'gray',
    shown: [[215], [127], [35]],
    shownFormat: 'gray'
  },
  {
    name: '12-bit gray in 16 bits (scaled to full range)',
    tags: { samplesPerPixel: 1, bitsAllocated: 16, bitsStored: 12, photometric: 'MONOCHROME2' },
    source: [[640], [2048], [3520]],
    bytesPerSample: 2,
    stored: [[10240], [32768], [56320]],
    storedFormat: 'gray16le',
    shown: grays,
    shownFormat: 'gray'
  },
  {
    // Unused upper bits, such as old overlay planes, must not reach the picture (N37).
    name: '12-bit gray in 16 bits with other bits set above it',
    tags: { samplesPerPixel: 1, bitsAllocated: 16, bitsStored: 12, highBit: 11, photometric: 'MONOCHROME2' },
    source: [[0xf000 + 640], [0x8000 + 2048], [0x1000 + 3520]],
    bytesPerSample: 2,
    stored: [[10240], [32768], [56320]],
    storedFormat: 'gray16le',
    shown: grays,
    shownFormat: 'gray'
  },
  {
    name: '6-bit gray in 8 bits with other bits set above it',
    tags: { samplesPerPixel: 1, bitsAllocated: 8, bitsStored: 6, highBit: 5, photometric: 'MONOCHROME2' },
    source: [[0xc0 + 10], [0x80 + 32], [0x40 + 55]],
    bytesPerSample: 1,
    stored: grays,
    storedFormat: 'gray',
    shown: grays,
    shownFormat: 'gray'
  },
  {
    name: '16-bit MONOCHROME1 (shown inverted)',
    tags: { samplesPerPixel: 1, bitsAllocated: 16, photometric: 'MONOCHROME1' },
    source: [[10240], [32768], [56320]],
    bytesPerSample: 2,
    stored: [[55295], [32767], [9215]],
    storedFormat: 'gray16le',
    shown: [[215], [127], [35]],
    shownFormat: 'gray'
  },
  {
    name: '12-bit MONOCHROME1 in 16 bits (scaled, then inverted)',
    tags: { samplesPerPixel: 1, bitsAllocated: 16, bitsStored: 12, photometric: 'MONOCHROME1' },
    source: [[640], [2048], [3520]],
    bytesPerSample: 2,
    stored: [[55295], [32767], [9215]],
    storedFormat: 'gray16le',
    shown: [[215], [127], [35]],
    shownFormat: 'gray'
  },
  {
    // Only the values the file's window names are spread over black to white (N38).
    name: '12-bit gray with a narrow window',
    tags: { samplesPerPixel: 1, bitsAllocated: 16, bitsStored: 12, photometric: 'MONOCHROME2', window: { black: 100, white: 200 } },
    source: [[50], [150], [4000]],
    bytesPerSample: 2,
    stored: [[0], [32768], [65535]],
    storedFormat: 'gray16le',
    shown: [[0], [128], [255]],
    shownFormat: 'gray'
  },
  {
    name: 'RGB',
    tags: { samplesPerPixel: 3, bitsAllocated: 8, photometric: 'RGB' },
    source: colours,
    bytesPerSample: 1,
    stored: colours,
    storedFormat: 'rgb24',
    shown: colours,
    shownFormat: 'rgb24'
  }
]

describe.each(CASES)('$name', (c) => {
  const plan = planFor(c.tags)
  const slug = c.name.replace(/[^a-z0-9]+/gi, '-')

  const intermediate = (lossless: boolean): string => {
    const raw = join(dir, `${slug}.raw`)
    writeFileSync(raw, flatFrames(c.source, c.bytesPerSample))
    const output = join(dir, `${slug}-${lossless ? 'lossless.mkv' : 'h264.mp4'}`)
    run(rawEncodeArgs({ input: raw, width: WIDTH, height: HEIGHT, pixelFormat: plan.format, fps: 10, output, filter: plan.filter, lossless }))
    return output
  }

  const tolerance = c.shownFormat === 'rgb24' ? COLOUR_TOLERANCE : TOLERANCE

  it('H.264: every source pixel survives, on a picture padded to even', () => {
    const middle = intermediate(false)
    expect(size(middle)).toEqual({ width: WIDTH + 1, height: HEIGHT + 1 })
    expectPixels(decode(middle, c.shownFormat), WIDTH + 1, HEIGHT + 1, c.shown, tolerance)
    expectEdgeKept(middle)

    const final = join(dir, `${slug}-final.mp4`)
    run(convertArgs(middle, final, { format: 'h264' }).args)
    expect(size(final)).toEqual({ width: WIDTH + 1, height: HEIGHT + 1 })
    expectPixels(decode(final, c.shownFormat), WIDTH + 1, HEIGHT + 1, c.shown, Math.max(tolerance, TOLERANCE * 2))
    expectEdgeKept(final)
  })

  it('lossless: the stored pixels are exact and not padded', () => {
    const middle = intermediate(true)
    const final = join(dir, `${slug}-archive.mkv`)
    run(convertArgs(middle, final, { format: 'lossless-mkv' }).args)
    for (const path of [middle, final]) {
      expect(size(path)).toEqual({ width: WIDTH, height: HEIGHT })
      const decoded = decode(path, c.storedFormat)
      const expected = flatFrames(c.stored, c.storedFormat === 'gray16le' ? 2 : 1)
      expect(decoded.equals(expected)).toBe(true)
    }
  })
})

describe.each(['gray', 'yuvj420p', 'yuvj444p'])('odd-sized JPEG series (%s)', (jpegFormat) => {
  it('converts to H.264 with every source pixel, and is copied as it is for the archive', () => {
    const raw = join(dir, `jpeg-${jpegFormat}.raw`)
    writeFileSync(raw, flatFrames([[128], [128], [128]], 1))
    const pattern = join(dir, `jpeg-${jpegFormat}-%05d.jpg`)
    run(quiet(['-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${WIDTH}x${HEIGHT}`, '-i', raw, '-pix_fmt', jpegFormat, '-q:v', '2', pattern]))

    const middle = join(dir, `jpeg-${jpegFormat}.mp4`)
    run(jpegSequenceArgs(pattern, 10, middle))
    expect(size(middle)).toEqual({ width: WIDTH + 1, height: HEIGHT + 1 })
    expectPixels(decode(middle, 'gray'), WIDTH + 1, HEIGHT + 1, [[128], [128], [128]], TOLERANCE)
    expectEdgeKept(middle)

    const archive = join(dir, `jpeg-${jpegFormat}.mkv`)
    run(jpegSequenceArgs(pattern, 10, archive, true))
    expect(size(archive)).toEqual({ width: WIDTH, height: HEIGHT })
  })
})

describe('JPEG series', () => {
  const frames = (name: string, format: string, plane: number[][]): string[] => {
    const raw = join(dir, `${name}.raw`)
    writeFileSync(raw, Buffer.concat(plane.flatMap((values) => values.map((v) => Buffer.alloc(WIDTH * HEIGHT, v)))))
    run(quiet(['-y', '-f', 'rawvideo', '-pix_fmt', format, '-s', `${WIDTH}x${HEIGHT}`, '-i', raw, '-q:v', '1', join(dir, `${name}-%05d.jpg`)]))
    return plane.map((_, i) => join(dir, `${name}-${String(i + 1).padStart(5, '0')}.jpg`))
  }

  it('of RGB pictures without a colour marker keeps its colours (N40)', () => {
    // Planes R, G and B, written as if they were Y, Cb and Cr; ffmpeg's own markers taken out.
    for (const path of frames('rgb', 'yuvj444p', colours)) {
      const jpeg = readFileSync(path)
      let start = 2
      while (jpeg[start + 1] === 0xe0 || jpeg[start + 1] === 0xfe) start += 2 + jpeg.readUInt16BE(start + 2)
      const bare = Buffer.concat([jpeg.subarray(0, 2), jpeg.subarray(start)])
      writeFileSync(path, markRgbJpeg(bare))
    }
    const video = join(dir, 'rgb-jpeg.mp4')
    run(jpegSequenceArgs(framePattern(dir, 'rgb-%05d.jpg'), 10, video))
    expectPixels(decode(video, 'rgb24'), WIDTH + 1, HEIGHT + 1, colours, COLOUR_TOLERANCE)
  })

  it('of grey pictures shows the window of the file (N38)', () => {
    frames('grey', 'gray', [[50], [150], [250]])
    const video = join(dir, 'grey-jpeg.mp4')
    run(jpegSequenceArgs(framePattern(dir, 'grey-%05d.jpg'), 10, video, false, false, windowFilter({ black: 100, white: 200 }, 8, 8)))
    expectPixels(decode(video, 'gray'), WIDTH + 1, HEIGHT + 1, [[0], [128], [255]], TOLERANCE)
  })

  it('a PNG sequence works in a folder with percent signs (N47)', () => {
    const folder = join(dir, '50% off %d')
    mkdirSync(folder)
    run(convertArgs(join(dir, 'grey-jpeg.mp4'), folder, { format: 'png-sequence' }).args)
    expect(readdirSync(folder)).toEqual(['frame_00001.png', 'frame_00002.png', 'frame_00003.png'])
  })
})
