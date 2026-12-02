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
 * - `dicomEncode`: a DICOM series' intermediate MP4; long, but a hung ffmpeg is killed after 30 minutes.
 */
export type ExecKind = 'probe' | 'encoders' | 'thumbnail' | 'encode' | 'dicomEncode' | 'proxy'

export const TIMEOUT_MS: Record<ExecKind, number> = {
  probe: 60_000,
  encoders: 60_000,
  thumbnail: 120_000,
  encode: 0,
  dicomEncode: 30 * 60_000,
  // The playback proxy of a long recording can take a while; a hung one is killed after two hours.
  proxy: 2 * 60 * 60_000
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

export type ConvertFormatName = 'h264' | 'h265' | 'dicom-jpegls' | 'png-sequence' | 'png-still'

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
    case 'h265':
      args.push('-c:v', 'libx265', '-preset', 'medium', '-crf', String(options.quality ?? 24), '-pix_fmt', 'yuv420p')
      break
    case 'dicom-jpegls':
      args.push('-c:v', 'jpegls')
      break
    case 'png-sequence':
      finalOutput = join(outputPath, 'frame_%05d.png')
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
