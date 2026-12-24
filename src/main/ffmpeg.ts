import { app } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { cacheKeyFor, createCachedWriter, evictCacheIn, notMoreOftenThan, sweepPartsIn } from './cacheWrite'
import { untilAborted } from './discCopy'
import { playsAsIs, type VideoFormat } from './playableSource'
import type { HevcSupport } from '@shared/types'
import { PROGRESS_ARGS, progressFraction } from './ffmpegProgress'
import { runWatched } from './watchedRun'
import { parseProbe, type ProbeResult } from './probeParse'
import {
  EVEN_SIZE_FILTER,
  cleanVideoArgs,
  convertArgs,
  execOptions,
  framePattern,
  imageThumbnailArgs,
  jpegSequenceArgs,
  quiet,
  rawEncodeArgs,
  runAttempts,
  streamHashArgs,
  videoThumbnailAttempts,
  type RawFrameFormat
} from './ffmpegExec'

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
  // Not "cache": Chromium owns userData/Cache (Windows paths ignore case) and wipes
  // every file in it at startup, which deleted all thumbnails and transcoded proxies.
  const dir = join(app.getPath('userData'), 'ecm-media-cache')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Cache key for a source file's proxy / thumbnail: path + size + mtime (see `cacheKeyFor`). */
function cacheKey(filePath: string): string {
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
export function sweepCacheParts(referencedThumbPaths: readonly string[] = []): void {
  sweepPartsIn(cacheDir())
  // Old and over-budget proxies go too (they are re-made on demand), and thumbnails no recording uses (D11).
  const referenced = new Set(referencedThumbPaths.map((p) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1).toLowerCase()))
  evictCacheIn(cacheDir(), Date.now(), referenced)
}

/** The size limit also holds while the app stays open for days (N49). Thumbnails are left to the startup sweep. */
const evictHourly = notMoreOftenThan(60 * 60_000, () => evictCacheIn(cacheDir()))

// Cache writes in flight: a second caller for the same file shares the first
// one's ffmpeg run instead of starting another (see `createCachedWriter`).
const cachedWrite = createCachedWriter()

export type { ProbeResult } from './probeParse'

export async function probe(filePath: string, signal?: AbortSignal): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(ffprobePath, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath
  ], execOptions('probe', signal))
  return parseProbe(stdout)
}

// By `cacheKey`, so a file is probed again only after it changes.
const videoFormats = new Map<string, VideoFormat>()

async function videoFormat(filePath: string, key: string): Promise<VideoFormat> {
  const known = videoFormats.get(key)
  if (known) return known
  try {
    const { codec, profile, pixFmt } = await probe(filePath)
    const format = { codec, profile, pixFmt }
    videoFormats.set(key, format)
    return format
  } catch {
    return { codec: null, profile: null }
  }
}

/**
 * Chromium's <video> element can't decode most real-world .avi codecs
 * (Xvid/MJPEG/etc. commonly produced by cardiac imaging equipment), so every
 * other container is transcoded once to an H.264 MP4 proxy and cached by
 * path + size + mtime (`cacheKey`). MP4 and WebM sources are returned as-is
 * unless their codec or HEVC profile is one Chromium can't play (`needsTranscode`).
 * A caller's `signal` stops waiting at once; the ffmpeg run itself is killed
 * only once every caller waiting on it has aborted (see `createCachedWriter`).
 */
export async function ensurePlayable(
  filePath: string,
  signal?: AbortSignal,
  hevc: HevcSupport = { main: false, main10: false }
): Promise<{ path: string; transcoded: boolean }> {
  const key = cacheKey(filePath)
  if (await playsAsIs(filePath, () => videoFormat(filePath, key), hevc)) {
    return { path: filePath, transcoded: false }
  }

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

  evictHourly()
  return { path: outPath, transcoded: true }
}

// Encoder probing ------------------------------------------------------------
//
// The bundled ffmpeg-static binary is a single fixed build -- it may or may
// not have been compiled with libx265 or FFV1. Rather than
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
        // Nor taken for an ffmpeg without the encoder (N48).
        throw new Error('Could not check the available encoders. Try again.')
      })
  }
  return encoderProbe
}

export interface EncoderSupport {
  h265: boolean
  ffv1: boolean
}

export async function listEncoders(): Promise<EncoderSupport> {
  const names = await probeEncoders()
  return {
    h265: names.has('libx265'),
    ffv1: names.has('ffv1')
  }
}

// General-purpose convert -----------------------------------------------------

export type ConvertFormat = 'h264' | 'h265' | 'lossless-mkv' | 'png-sequence' | 'png-still'

export interface ConvertOptions {
  /** Aborting kills the ffmpeg process (converter cancel / pause). */
  signal?: AbortSignal
  format: ConvertFormat
  /** CRF-style quality, 0-51 (lower = better), used by h264/h265. */
  quality?: number
  /** 25-200, 100 = source size. */
  scalePercent?: number
  stripAudio?: boolean
  /** Called with how far the run is, 0 to 1, when the source's length is known. */
  onProgress?: (fraction: number) => void
  /** Frame rate to assume for a PNG/JPEG frame-sequence source (dicom.ts intermediates). */
  frameRate?: number
  /** De-identify: strips container/stream metadata only -- never touches on-screen pixel content. */
  stripMetadata?: boolean
}

export interface ConvertResult {
  outputPath: string
}

/**
 * Runs a Converter encode, which has no time limit of its own: instead it is ended once it stops
 * getting anywhere for `STALL_MS` (CR-53).
 */
async function runEncode(args: string[], inputPath: string, options: ConvertOptions): Promise<void> {
  const total = options.onProgress ? await probe(inputPath, options.signal).catch(() => null) : null
  await runWatched(
    (signal) => {
      const pending = execFileAsync(ffmpegPath, [...PROGRESS_ARGS, ...args], execOptions('encode', signal))
      return { done: pending, stdout: pending.child.stdout }
    },
    {
      signal: options.signal,
      onProgress: (progress) => {
        const fraction = total ? progressFraction(progress, total) : null
        if (fraction !== null) options.onProgress?.(fraction)
      }
    }
  )
}

/**
 * General-purpose transcode used by the Converter engine. `outputPath` is a
 * file path for h264/h265/lossless-mkv/png-still, or a directory for
 * png-sequence (created here if missing), into which `frame_%05d.png` files
 * are written. A file path may end `.part` (written, then renamed by the
 * caller); the container is then given explicitly.
 */
export async function convert(inputPath: string, outputPath: string, options: ConvertOptions): Promise<ConvertResult> {
  // The check itself can take a while: a cancel doesn't wait for it (N48).
  const encoders = (): Promise<EncoderSupport> => (options.signal ? untilAborted(listEncoders(), options.signal) : listEncoders())
  if (options.format === 'h265' && !(await encoders()).h265) throw new Error('This ffmpeg build does not include an H.265/HEVC encoder.')
  if (options.format === 'lossless-mkv' && !(await encoders()).ffv1) throw new Error('This ffmpeg build does not include the FFV1 encoder.')
  if (options.format === 'png-sequence') mkdirSync(outputPath, { recursive: true })
  const { args, finalOutput } = convertArgs(inputPath, outputPath, options)
  await runEncode(args, inputPath, options)
  return { outputPath: options.format === 'png-sequence' ? outputPath : finalOutput }
}

/**
 * Copies a video's streams, untouched, into a new file without any tags, and checks that the copy holds
 * exactly the same compressed data (N52). Rejects when either isn't possible; `outputPath` may then be partly written.
 */
export async function copyVideoWithoutTags(inputPath: string, outputPath: string, extension: string, signal?: AbortSignal): Promise<void> {
  const args = cleanVideoArgs(inputPath, outputPath, extension)
  if (!args) throw new Error('Unknown kind of video file.')
  await runWatched(
    (runSignal) => {
      const pending = execFileAsync(ffmpegPath, [...PROGRESS_ARGS, ...args], execOptions('encode', runSignal))
      return { done: pending, stdout: pending.child.stdout }
    },
    { signal }
  )
  const streams = async (path: string): Promise<string> => (await execFileAsync(ffmpegPath, streamHashArgs(path), execOptions('streamHash', signal))).stdout.trim()
  const original = await streams(inputPath)
  if (!original || original !== (await streams(outputPath))) throw new Error('The copy without tags does not hold the same video.')
}

// DICOM intermediate helpers ---------------------------------------------
//
// dicom.ts hands these raw/encapsulated pixel data it has already extracted
// (via dicom-parser) -- the actual pixel *decode* for both cases happens here
// in ffmpeg, which natively understands rawvideo and baseline JPEG, so no
// JS-side image codec is needed.

/** Encodes a flat rawvideo buffer (already written to `rawFilePath`): a playable H.264 MP4, or a lossless FFV1 MKV. */
export async function encodeRawVideo(
  rawFilePath: string,
  width: number,
  height: number,
  pixelFormat: RawFrameFormat,
  fps: number,
  outPath: string,
  signal?: AbortSignal,
  videoFilter?: string | null,
  lossless?: boolean,
  watch?: DicomEncodeWatch
): Promise<void> {
  const args = rawEncodeArgs({ input: rawFilePath, width, height, pixelFormat, fps, output: outPath, filter: videoFilter, lossless })
  await runDicomEncode(args, signal, watch)
}

/** The same for numbered baseline JPEG frame files (`frame_%05d.jpg` in `frameDir`); lossless copies the frames as they are. */
export async function encodeJpegSequence(
  frameDir: string,
  fps: number,
  outPath: string,
  signal?: AbortSignal,
  lossless?: boolean,
  watch?: DicomEncodeWatch,
  negate = false,
  window: string | null = null
): Promise<void> {
  await runDicomEncode(jpegSequenceArgs(framePattern(frameDir, 'frame_%05d.jpg'), fps, outPath, lossless, negate, window), signal, watch)
}

/** How a DICOM encode reports progress: `fraction` is frames written over `totalFrames`. */
export interface DicomEncodeWatch {
  totalFrames: number
  onProgress?: (fraction: number) => void
}

/**
 * F27: a DICOM encode reports progress and, like any other encode, is ended by the stall watchdog when
 * it stops getting anywhere -- not only by the 30-minute `dicomEncode` timeout.
 */
async function runDicomEncode(args: string[], signal: AbortSignal | undefined, watch: DicomEncodeWatch | undefined): Promise<void> {
  await runWatched(
    (runSignal) => {
      const pending = execFileAsync(ffmpegPath, [...PROGRESS_ARGS, ...args], execOptions('dicomEncode', runSignal))
      return { done: pending, stdout: pending.child.stdout }
    },
    {
      signal,
      onProgress: (progress) => {
        if (!watch?.onProgress || !progress.frame || watch.totalFrames <= 0) return
        watch.onProgress(Math.min(1, progress.frame / watch.totalFrames))
      }
    }
  )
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
