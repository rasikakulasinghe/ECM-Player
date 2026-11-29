import { app } from 'electron'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

// ffmpeg-static / ffprobe-static export the absolute path to the bundled binary.
// electron-vite's externalizeDepsPlugin keeps these as real `require()`s at runtime.
import ffmpegPathRaw from 'ffmpeg-static'
import ffprobePathPkg from 'ffprobe-static'

const execFileAsync = promisify(execFile)

// ffmpeg-static's packaged path breaks once bundled into an asar archive;
// unpack it (electron-builder's asarUnpack, configured in package.json's build
// field in a later phase) — for `npm run dev` the path is used as-is.
const ffmpegPath = (ffmpegPathRaw as unknown as string).replace('app.asar', 'app.asar.unpacked')
const ffprobePath = ffprobePathPkg.path.replace('app.asar', 'app.asar.unpacked')

export function cacheDir(): string {
  const dir = join(app.getPath('userData'), 'cache')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function hashFor(filePath: string): string {
  return createHash('sha1').update(filePath).digest('hex')
}

export interface ProbeResult {
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  width?: number | null
  height?: number | null
}

interface FfprobeStream {
  width?: number
  height?: number
  codec_type?: string
  codec_name?: string
  r_frame_rate?: string
  avg_frame_rate?: string
  nb_frames?: string
  duration?: string
}

interface FfprobeOutput {
  streams?: FfprobeStream[]
  format?: { duration?: string }
}

function parseFrameRate(rate: string | undefined): number | null {
  if (!rate) return null
  const [num, den] = rate.split('/').map(Number)
  if (!den) return num || null
  return den === 0 ? null : num / den
}

export async function probe(filePath: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(ffprobePath, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath
  ])
  const parsed = JSON.parse(stdout) as FfprobeOutput
  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video')

  const fps = parseFrameRate(videoStream?.avg_frame_rate) ?? parseFrameRate(videoStream?.r_frame_rate)
  const duration = Number(videoStream?.duration ?? parsed.format?.duration) || null
  let frameCount = Number(videoStream?.nb_frames) || null
  if (!frameCount && fps && duration) {
    frameCount = Math.round(fps * duration)
  }

  return {
    fps,
    frameCount,
    duration,
    codec: videoStream?.codec_name ?? null,
    width: videoStream?.width ?? null,
    height: videoStream?.height ?? null
  }
}

/**
 * Chromium's <video> element can't decode most real-world .avi codecs
 * (Xvid/MJPEG/etc. commonly produced by cardiac imaging equipment), so every
 * non-MP4 source is transcoded once to an H.264 MP4 proxy and cached by
 * content hash. MP4 sources are returned as-is.
 */
export async function ensurePlayable(filePath: string): Promise<{ path: string; transcoded: boolean }> {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.mp4') || lower.endsWith('.webm')) {
    return { path: filePath, transcoded: false }
  }

  const outPath = join(cacheDir(), `${hashFor(filePath)}.mp4`)
  if (existsSync(outPath)) {
    return { path: outPath, transcoded: true }
  }

  await execFileAsync(ffmpegPath, [
    '-y',
    '-i',
    filePath,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-an',
    outPath
  ])

  return { path: outPath, transcoded: true }
}

// Encoder probing ------------------------------------------------------------
//
// The bundled ffmpeg-static binary is a single fixed build -- it may or may
// not have been compiled with libx265 or a JPEG-LS encoder. Rather than
// assuming either is present (and silently falling back to a different codec
// if it isn't, which the Converter spec explicitly forbids), probe the real
// `ffmpeg -encoders` output once and cache it for the life of the process.

let encoderProbe: Promise<Set<string>> | null = null

async function probeEncoders(): Promise<Set<string>> {
  if (!encoderProbe) {
    encoderProbe = execFileAsync(ffmpegPath, ['-hide_banner', '-encoders'])
      .then(({ stdout }) => {
        const names = new Set<string>()
        for (const line of stdout.split('\n')) {
          // Lines look like: " V..... libx265              libx265 H.265 / HEVC"
          const match = /^\s*[VAS.][F.][S.][X.][B.][D.]\s+(\S+)/.exec(line)
          if (match) names.add(match[1])
        }
        return names
      })
      .catch(() => new Set<string>())
  }
  return encoderProbe
}

export interface EncoderSupport {
  h265: boolean
  jpegls: boolean
}

export async function listEncoders(): Promise<EncoderSupport> {
  const names = await probeEncoders()
  return {
    h265: names.has('libx265'),
    jpegls: names.has('jpegls') || names.has('libopenjpeg')
  }
}

// General-purpose convert -----------------------------------------------------

export type ConvertFormat = 'h264' | 'h265' | 'dicom-jpegls' | 'png-sequence' | 'png-still'

export interface ConvertOptions {
  /** Aborting kills the ffmpeg process (converter cancel / pause). */
  signal?: AbortSignal
  format: ConvertFormat
  /** CRF-style quality, 0-51 (lower = better), used by h264/h265. */
  quality?: number
  /** 25-200, 100 = source size. */
  scalePercent?: number
  stripAudio?: boolean
  /** Frame rate to assume for a PNG/JPEG frame-sequence source (dicom.ts intermediates). */
  frameRate?: number
  /** De-identify: strips container/stream metadata only -- never touches on-screen pixel content. */
  stripMetadata?: boolean
}

export interface ConvertResult {
  outputPath: string
}

/**
 * General-purpose transcode used by the Converter engine. `outputPath` is a
 * file path for h264/h265/dicom-jpegls/png-still, or a directory (already
 * created by the caller) for png-sequence, into which `frame_%05d.png` files
 * are written.
 */
export async function convert(inputPath: string, outputPath: string, options: ConvertOptions): Promise<ConvertResult> {
  const args: string[] = ['-y']
  if (options.frameRate) args.push('-r', String(options.frameRate))
  args.push('-i', inputPath)

  const scale = options.scalePercent && options.scalePercent !== 100 ? options.scalePercent / 100 : null
  const vf: string[] = []
  if (scale) vf.push(`scale=trunc(iw*${scale}/2)*2:trunc(ih*${scale}/2)*2`)

  let finalOutput = outputPath

  switch (options.format) {
    case 'h264':
      args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(options.quality ?? 20), '-pix_fmt', 'yuv420p')
      break
    case 'h265': {
      const support = await listEncoders()
      if (!support.h265) throw new Error('This ffmpeg build does not include an H.265/HEVC encoder.')
      args.push('-c:v', 'libx265', '-preset', 'medium', '-crf', String(options.quality ?? 24), '-pix_fmt', 'yuv420p')
      break
    }
    case 'dicom-jpegls': {
      const support = await listEncoders()
      if (!support.jpegls) throw new Error('This ffmpeg build does not include a JPEG-LS encoder.')
      args.push('-c:v', 'jpegls')
      break
    }
    case 'png-sequence':
      mkdirSync(outputPath, { recursive: true })
      finalOutput = join(outputPath, 'frame_%05d.png')
      break
    case 'png-still':
      args.push('-frames:v', '1')
      break
    default:
      break
  }

  if (options.stripAudio || options.format === 'png-sequence' || options.format === 'png-still') {
    args.push('-an')
  }
  if (vf.length > 0) args.push('-vf', vf.join(','))
  if (options.stripMetadata) args.push('-map_metadata', '-1')

  args.push(finalOutput)
  await execFileAsync(ffmpegPath, args, { signal: options.signal })
  return { outputPath: options.format === 'png-sequence' ? outputPath : finalOutput }
}

// DICOM intermediate helpers ---------------------------------------------
//
// dicom.ts hands these raw/encapsulated pixel data it has already extracted
// (via dicom-parser) -- the actual pixel *decode* for both cases happens here
// in ffmpeg, which natively understands rawvideo and baseline JPEG, so no
// JS-side image codec is needed.

/** Encodes a flat rawvideo buffer (already written to `rawFilePath`) into a playable H.264 MP4. */
export async function encodeRawVideoToMp4(
  rawFilePath: string,
  width: number,
  height: number,
  pixelFormat: 'gray8' | 'rgb24' | 'gray16le',
  fps: number,
  outPath: string
): Promise<void> {
  await execFileAsync(ffmpegPath, [
    '-y',
    '-f',
    'rawvideo',
    '-pix_fmt',
    pixelFormat,
    '-s',
    `${width}x${height}`,
    '-r',
    String(fps),
    '-i',
    rawFilePath,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-an',
    outPath
  ])
}

/** Encodes a numbered sequence of baseline JPEG frame files (`frame_%05d.jpg` in `frameDir`) into a playable H.264 MP4. */
export async function encodeJpegSequenceToMp4(frameDir: string, fps: number, outPath: string): Promise<void> {
  await execFileAsync(ffmpegPath, [
    '-y',
    '-f',
    'image2',
    '-framerate',
    String(fps),
    '-i',
    join(frameDir, 'frame_%05d.jpg'),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-an',
    outPath
  ])
}

export async function thumbnail(filePath: string, isImage: boolean): Promise<string> {
  const outPath = join(cacheDir(), `${hashFor(filePath)}.thumb.jpg`)
  if (existsSync(outPath)) return outPath

  if (isImage) {
    await execFileAsync(ffmpegPath, ['-y', '-i', filePath, '-vf', 'scale=320:-1', outPath])
  } else {
    await execFileAsync(ffmpegPath, [
      '-y',
      '-ss',
      '00:00:01',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-vf',
      'scale=320:-1',
      outPath
    ])
  }

  return outPath
}
