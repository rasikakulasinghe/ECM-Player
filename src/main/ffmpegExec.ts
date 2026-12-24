import { join } from 'node:path'
import { abortError, partContainerArgs } from './cacheWrite'

// Electron-free rules for how `ffmpeg.ts` runs ffmpeg / ffprobe, so they can be unit-tested.

/**
 * Global ffmpeg flags put before every other argument: no banner, no progress
 * stats and only real errors on stderr. Without these a long transcode's
 * progress output can overflow `execFile`'s stdout/stderr buffer and kill the
 * run, and a failure's message is buried in noise.
 */
export const QUIET_ARGS: readonly string[] = ['-hide_banner', '-nostats', '-loglevel', 'error']

/** Prefixes `args` with `QUIET_ARGS`. */
export function quiet(args: readonly string[]): string[] {
  return [...QUIET_ARGS, ...args]
}

/** Upper bound for stdout/stderr a call may produce (Node's default is 1 MB). */
export const MAX_BUFFER = 64 * 1024 * 1024

/**
 * - `probe` / `encoders` / `thumbnail`: short-lived; a hung ffmpeg is killed after a timeout.
 * - `encode`: may legitimately run a long time; stopped only by its AbortSignal.
 * - `dicomEncode`: a DICOM series' intermediate (an MP4, or the lossless MKV archive); long, but a hung
 *   ffmpeg is stopped by the stall watchdog, and killed after 30 minutes in any case.
 * - `proxy`: the playback proxy of a recording Chromium can't play; killed after two hours.
 * - `streamHash`: reads a whole video to compare it with its copy, never decoding it; killed after two hours.
 */
export type ExecKind = 'probe' | 'encoders' | 'thumbnail' | 'encode' | 'dicomEncode' | 'proxy' | 'streamHash'

const TIMEOUT_MS: Record<ExecKind, number> = {
  probe: 60_000,
  encoders: 60_000,
  thumbnail: 120_000,
  encode: 0,
  dicomEncode: 30 * 60_000,
  // The playback proxy of a long recording can take a while; a hung one is killed after two hours.
  proxy: 2 * 60 * 60_000,
  streamHash: 2 * 60 * 60_000
}

export interface ExecOptions {
  maxBuffer: number
  /** Milliseconds; 0 means no timeout. */
  timeout: number
  signal?: AbortSignal
}

/** `execFile` options for one call of `kind`. */
export function execOptions(kind: ExecKind, signal?: AbortSignal): ExecOptions {
  const opts: ExecOptions = { maxBuffer: MAX_BUFFER, timeout: TIMEOUT_MS[kind] }
  if (signal) opts.signal = signal
  return opts
}

/**
 * ffmpeg argument lists for a video's thumbnail, tried in order: a frame 1 s in
 * (past a typical fade-in), then the first frame -- a video shorter than 1 s
 * has nothing at 1 s, so the seek writes no output.
 */
export function videoThumbnailAttempts(filePath: string, partPath: string): string[][] {
  const tail = ['-frames:v', '1', '-vf', 'scale=320:-1', partPath]
  return [quiet(['-y', '-ss', '00:00:01', '-i', filePath, ...tail]), quiet(['-y', '-i', filePath, ...tail])]
}

/** Rounds the picture size down to even numbers, as yuv420p H.264/H.265 require. */
export const EVEN_SIZE_FILTER = 'scale=trunc(iw/2)*2:trunc(ih/2)*2'

/** A numbered-files pattern in `folder`. ffmpeg reads the whole path as the pattern, so a `%` of the folder is doubled (N47). */
export function framePattern(folder: string, name: string): string {
  return join(folder.replace(/%/g, '%%'), name)
}

export type ConvertFormatName = 'h264' | 'h265' | 'lossless-mkv' | 'png-sequence' | 'png-still'

export interface ConvertArgOptions {
  format: ConvertFormatName
  quality?: number
  scalePercent?: number
  stripAudio?: boolean
  frameRate?: number
  stripMetadata?: boolean
}

/**
 * The ffmpeg argument list for a Converter job, and the real output name ffmpeg is given (a PNG sequence
 * writes `frame_%05d.png` inside the folder). De-identify adds `-map_metadata -1`; a `.part` output also
 * gets an explicit container. Pure, so the rules (A-25, A-28) can be tested.
 */
export function convertArgs(inputPath: string, outputPath: string, options: ConvertArgOptions): { args: string[]; finalOutput: string } {
  const args: string[] = quiet(['-y'])
  if (options.frameRate) args.push('-r', String(options.frameRate))
  args.push('-i', inputPath)

  // A lossless copy is stream-copied, so no filter (scale) can apply to it.
  const scale = options.format !== 'lossless-mkv' && options.scalePercent && options.scalePercent !== 100 ? options.scalePercent / 100 : null
  const vf: string[] = []
  if (scale) vf.push(`scale=trunc(iw*${scale}/2)*2:trunc(ih*${scale}/2)*2`)
  // libx264/libx265 with yuv420p refuse odd widths or heights (A-28).
  else if (options.format === 'h264' || options.format === 'h265') vf.push(EVEN_SIZE_FILTER)

  let finalOutput = outputPath
  switch (options.format) {
    case 'h264':
      args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(options.quality ?? 20), '-pix_fmt', 'yuv420p')
      break
    case 'h265':
      args.push('-c:v', 'libx265', '-preset', 'medium', '-crf', String(options.quality ?? 24), '-pix_fmt', 'yuv420p')
      break
    case 'lossless-mkv':
      // The input is the DICOM decode, already FFV1 or the series' own JPEG frames.
      args.push('-c:v', 'copy')
      break
    case 'png-sequence':
      finalOutput = framePattern(outputPath, 'frame_%05d.png')
      break
    case 'png-still':
      args.push('-frames:v', '1')
      break
  }

  if (options.stripAudio || options.format === 'png-sequence' || options.format === 'png-still') args.push('-an')
  if (vf.length > 0) args.push('-vf', vf.join(','))
  if (options.stripMetadata) args.push('-map_metadata', '-1')
  // A `.part` output name (the Converter's write-then-rename) hides the real extension, so name the container explicitly.
  args.push(...partContainerArgs(finalOutput, options.format))
  args.push(finalOutput)
  return { args, finalOutput }
}

/** What a tag-free copy carries over: every picture stream that is not cover art, and the sound, as they are. */
const PLAYED_STREAMS: readonly string[] = ['-map', '0:V', '-map', '0:a?', '-c', 'copy']

/** ffmpeg's container for a video extension the library accepts. */
const CONTAINERS: Record<string, string> = { '.avi': 'avi', '.mp4': 'mp4', '.mov': 'mov', '.mkv': 'matroska', '.webm': 'webm' }

/**
 * ffmpeg arguments that copy a video into the same kind of file without re-encoding and without anything a
 * name could be stored in (N52): no tags of the file or its streams, chapters, cover art, subtitles, data or
 * attachments. `+bitexact` leaves out the writer's name and random ids, so the same video always gives the
 * same bytes. The container is named, as `output` is a scratch name. Null for an unknown extension.
 */
export function cleanVideoArgs(input: string, output: string, extension: string): string[] | null {
  const container = CONTAINERS[extension.toLowerCase()]
  if (!container) return null
  return quiet(['-y', '-i', input, ...PLAYED_STREAMS, '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-f', container, output])
}

/** ffmpeg arguments that print a checksum of each stream `cleanVideoArgs` copies, over its compressed data. */
export function streamHashArgs(input: string): string[] {
  return quiet(['-i', input, ...PLAYED_STREAMS, '-f', 'streamhash', '-hash', 'sha256', 'pipe:1'])
}

/**
 * Adds a black column or row to an odd-sized picture, which yuv420p H.264 cannot hold. Padding keeps
 * every source pixel (cropping would not). It goes last, so an inverting filter doesn't turn it white.
 */
export const EVEN_PAD_FILTER = 'pad=ceil(iw/2)*2:ceil(ih/2)*2'

const H264_INTERMEDIATE: readonly string[] = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p']

export type RawFrameFormat = 'gray8' | 'rgb24' | 'gray16le'

/** The pixel format FFV1 stores each raw format in: gray as it is, RGB as `bgr0`, which loses nothing. */
const FFV1_PIX_FMT: Record<RawFrameFormat, string> = { gray8: 'gray', gray16le: 'gray16le', rgb24: 'bgr0' }

/** ffmpeg arguments that encode a DICOM series' raw frames: H.264 for a playable copy, FFV1 for the lossless archive (CR-14). */
export function rawEncodeArgs(o: {
  input: string
  width: number
  height: number
  pixelFormat: RawFrameFormat
  fps: number
  output: string
  filter?: string | null
  lossless?: boolean
}): string[] {
  const codec = o.lossless ? ['-c:v', 'ffv1', '-level', '3', '-pix_fmt', FFV1_PIX_FMT[o.pixelFormat]] : H264_INTERMEDIATE
  const filters = [o.filter, o.lossless ? null : EVEN_PAD_FILTER].filter(Boolean)
  const filter = filters.length ? ['-vf', filters.join(',')] : []
  return quiet(['-y', '-f', 'rawvideo', '-pix_fmt', o.pixelFormat, '-s', `${o.width}x${o.height}`, '-r', String(o.fps), '-i', o.input, ...codec, ...filter, '-an', o.output])
}

/**
 * The same for a series of JPEG frame files: re-encoded to H.264, or stream-copied for the lossless
 * archive. `negate` shows a MONOCHROME1 series the right way round (F25), and `window` is a grey series'
 * `windowFilter` (N38); neither is possible with a copy.
 */
export function jpegSequenceArgs(framePattern: string, fps: number, output: string, lossless = false, negate = false, window: string | null = null): string[] {
  // Padding in 4:4:4 keeps the last column and row of a JPEG whose chroma is stored at half size.
  const codec = lossless ? ['-c:v', 'copy'] : ['-vf', `${window ? `format=gray,${window},` : ''}${negate ? 'negate,' : ''}format=yuvj444p,${EVEN_PAD_FILTER}`, ...H264_INTERMEDIATE]
  return quiet(['-y', '-f', 'image2', '-framerate', String(fps), '-i', framePattern, ...codec, '-an', output])
}

/** ffmpeg arguments for a picture's thumbnail. */
export function imageThumbnailArgs(filePath: string, partPath: string): string[] {
  return quiet(['-y', '-i', filePath, '-vf', 'scale=320:-1', partPath])
}

/**
 * Runs each attempt until one both succeeds and `produced()` reports output.
 * An abort (`signal`) or a timeout kill stops at once and is never retried. When every attempt
 * fails, the last failure is thrown ("produced no output" when ffmpeg exited
 * cleanly but wrote nothing).
 */
export async function runAttempts(
  attempts: readonly (readonly string[])[],
  exec: (args: readonly string[]) => Promise<unknown>,
  produced: () => boolean,
  signal?: AbortSignal
): Promise<void> {
  let lastError: unknown = new Error('ffmpeg produced no output')
  for (const args of attempts) {
    if (signal?.aborted) throw abortError()
    try {
      await exec(args)
    } catch (err) {
      // An abort or a timeout kill (`execFile` sets `killed`) is final: retrying would just hang again.
      if (signal?.aborted || (err as { killed?: boolean } | null)?.killed) throw err
      lastError = err
      continue
    }
    if (produced()) return
    lastError = new Error('ffmpeg produced no output')
  }
  throw lastError
}
