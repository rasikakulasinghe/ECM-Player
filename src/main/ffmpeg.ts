import { app } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { cacheKeyFor, createCachedWriter, evictCacheIn, partContainerArgs, sweepPartsIn } from './cacheWrite'
import { execOptions, imageThumbnailArgs, quiet, runAttempts, videoThumbnailAttempts } from './ffmpegExec'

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

/** Rounds the picture size down to even numbers, as yuv420p H.264/H.265 require. */
const EVEN_SIZE_FILTER = 'scale=trunc(iw/2)*2:trunc(ih/2)*2'

export function cacheDir(): string {
  // Not "cache": Chromium owns userData/Cache (Windows paths ignore case) and wipes
  // every file in it at startup, which deleted all thumbnails and transcoded proxies.
  const dir = join(app.getPath('userData'), 'ecm-media-cache')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Cache key for a source file's proxy / thumbnail: path + size + mtime (see `cacheKeyFor`). */
export function cacheKey(filePath: string): string {
  return cacheKeyFor(filePath)
}

/** Where `thumbnail()` caches `filePath`'s thumbnail, and the `.part` name it is written under first. */
function thumbCachePaths(filePath: string): { outPath: string; partPath: string } {
  const base = join(cacheDir(), cacheKey(filePath))
  return { outPath: `${base}.thumb.jpg`, partPath: `${base}.part.thumb.jpg` }
}

/** Where `thumbnail()` caches `filePath`'s thumbnail. */
export function thumbCachePath(filePath: string): string {
  return thumbCachePaths(filePath).outPath
}

/** Removes `*.part.*` leftovers of cache writes a crash or quit interrupted (startup housekeeping). */
export function sweepCacheParts(): void {
  sweepPartsIn(cacheDir())
  // Old and over-budget proxies go too (they are re-made on demand).
  evictCacheIn(cacheDir())
}

// Cache writes in flight: a second caller for the same file shares the first
// one's ffmpeg run instead of starting another (see `createCachedWriter`).
const cachedWrite = createCachedWriter()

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
  ], execOptions('probe'))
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
 * path + size + mtime (`cacheKey`). MP4 sources are returned as-is.
 * A caller's `signal` stops waiting at once; the ffmpeg run itself is killed
 * only once every caller waiting on it has aborted (see `createCachedWriter`).
 */
export async function ensurePlayable(filePath: string, signal?: AbortSignal): Promise<{ path: string; transcoded: boolean }> {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.mp4') || lower.endsWith('.webm')) {
    return { path: filePath, transcoded: false }
  }

  const key = cacheKey(filePath)
  const outPath = await cachedWrite(
    join(cacheDir(), `${key}.mp4`),
    join(cacheDir(), `${key}.part.mp4`),
    (partPath, runSignal) =>
      execFileAsync(
        ffmpegPath,
        quiet(['-y', '-i', filePath, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-vf', EVEN_SIZE_FILTER, '-an', partPath]),
        // A hang on a corrupt source ends after the proxy timeout instead of pinning the cache entry forever (E-70).
        execOptions('proxy', runSignal)
      ),
    signal
  )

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
    encoderProbe = execFileAsync(ffmpegPath, ['-hide_banner', '-encoders'], execOptions('encoders'))
      .then(({ stdout }) => {
        const names = new Set<string>()
        for (const line of stdout.split('\n')) {
          // Lines look like: " V..... libx265              libx265 H.265 / HEVC"
          const match = /^\s*[VAS.][F.][S.][X.][B.][D.]\s+(\S+)/.exec(line)
          if (match) names.add(match[1])
        }
        return names
      })
      .catch(() => {
        // A failed probe must not be remembered for the whole session (E-71): the next call tries again.
        encoderProbe = null
        return new Set<string>()
      })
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
 * file path for h264/h265/dicom-jpegls/png-still, or a directory for
 * png-sequence (created here if missing), into which `frame_%05d.png` files
 * are written. A file path may end `.part` (written, then renamed by the
 * caller); the container is then given explicitly.
 */
export async function convert(inputPath: string, outputPath: string, options: ConvertOptions): Promise<ConvertResult> {
  const args: string[] = quiet(['-y'])
  if (options.frameRate) args.push('-r', String(options.frameRate))
  args.push('-i', inputPath)

  const scale = options.scalePercent && options.scalePercent !== 100 ? options.scalePercent / 100 : null
  const vf: string[] = []
  if (scale) vf.push(`scale=trunc(iw*${scale}/2)*2:trunc(ih*${scale}/2)*2`)
  // libx264/libx265 with yuv420p refuse odd widths or heights (A-28).
  else if (options.format === 'h264' || options.format === 'h265') vf.push(EVEN_SIZE_FILTER)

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
  // A `.part` output name (the Converter's write-then-rename) hides the real
  // extension, so name the container explicitly.
  args.push(...partContainerArgs(finalOutput, options.format))

  args.push(finalOutput)
  await execFileAsync(ffmpegPath, args, execOptions('encode', options.signal))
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
  outPath: string,
  signal?: AbortSignal,
  videoFilter?: string | null
): Promise<void> {
  await execFileAsync(ffmpegPath, quiet([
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
    ...(videoFilter ? ['-vf', videoFilter] : []),
    '-an',
    outPath
  ]), execOptions('dicomEncode', signal))
}

/** Encodes a numbered sequence of baseline JPEG frame files (`frame_%05d.jpg` in `frameDir`) into a playable H.264 MP4. */
export async function encodeJpegSequenceToMp4(frameDir: string, fps: number, outPath: string, signal?: AbortSignal): Promise<void> {
  await execFileAsync(ffmpegPath, quiet([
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
  ]), execOptions('dicomEncode', signal))
}

/**
 * Cached 320 px thumbnail. A video's frame is taken 1 s in, or from the start
 * when that seek gives nothing (a video shorter than 1 s). A hung ffmpeg is
 * killed by the thumbnail timeout (see `execOptions`).
 */
export async function thumbnail(filePath: string, isImage: boolean): Promise<string> {
  const { outPath, partPath: thumbPart } = thumbCachePaths(filePath)
  return cachedWrite(outPath, thumbPart, (partPath, signal) => {
    // A seek that finds no frame never opens the output, so a stale part file would pass as output.
    rmSync(partPath, { force: true })
    const attempts = isImage ? [imageThumbnailArgs(filePath, partPath)] : videoThumbnailAttempts(filePath, partPath)
    return runAttempts(
      attempts,
      (args) => execFileAsync(ffmpegPath, [...args], execOptions('thumbnail', signal)),
      () => existsSync(partPath) && statSync(partPath).size > 0,
      signal
    )
  })
}
