import { abortError } from './cacheWrite'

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
