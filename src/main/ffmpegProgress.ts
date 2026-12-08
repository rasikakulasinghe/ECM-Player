// Electron-free handling of `ffmpeg -progress pipe:1` output, and the watchdog that ends a run which
// stops getting anywhere (CR-53).

/** Put before the other arguments: ffmpeg then writes `key=value` progress blocks to stdout. */
export const PROGRESS_ARGS: readonly string[] = ['-progress', 'pipe:1']

/** A run with no progress for this long is ended. */
export const STALL_MS = 5 * 60_000
export const STALL_MESSAGE = 'The conversion made no progress for 5 minutes and was stopped.'

export interface FfmpegProgress {
  /** Seconds of output written; null when ffmpeg reports none (some image outputs). */
  seconds: number | null
  frame: number | null
}

/**
 * Takes stdout as it arrives and calls `onAdvance` once per block that is further on than the last.
 * A block that repeats the same figures is not progress.
 */
export function createProgressReader(onAdvance: (progress: FfmpegProgress) => void): (chunk: string | Buffer) => void {
  let buffered = ''
  let block: Record<string, string> = {}
  let last = ''
  return (chunk) => {
    buffered += String(chunk)
    const lines = buffered.split('\n')
    buffered = lines.pop() ?? ''
    for (const line of lines) {
      const at = line.indexOf('=')
      if (at === -1) continue
      const key = line.slice(0, at).trim()
      block[key] = line.slice(at + 1).trim()
      if (key !== 'progress') continue
      const figures = `${block.out_time_us}|${block.frame}|${block.total_size}`
      if (figures !== last) {
        last = figures
        const microseconds = Number(block.out_time_us)
        const frame = Number(block.frame)
        onAdvance({
          seconds: Number.isFinite(microseconds) && microseconds >= 0 ? microseconds / 1_000_000 : null,
          frame: Number.isFinite(frame) ? frame : null
        })
      }
      block = {}
    }
  }
}

/** How far a run is, 0 to 1; null when neither the length nor the frame count is known. */
export function progressFraction(done: FfmpegProgress, total: { duration: number | null; frameCount: number | null }): number | null {
  let fraction: number | null = null
  if (done.seconds !== null && total.duration) fraction = done.seconds / total.duration
  else if (done.frame !== null && total.frameCount) fraction = done.frame / total.frameCount
  return fraction === null ? null : Math.min(1, Math.max(0, fraction))
}

/**
 * Calls `onStall` after `ms` of awake time without a `touch()`. It counts short interval ticks rather
 * than setting one long timeout: time the PC slept fires at most one tick, so it isn't counted.
 */
export function createStallWatchdog(ms: number, onStall: () => void): { touch: () => void; stop: () => void } {
  const tickMs = Math.min(10_000, ms / 10)
  const ticksToStall = Math.ceil(ms / tickMs)
  let idle = 0
  let timer: ReturnType<typeof setInterval> | null = null
  const stop = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }
  const start = (): void => {
    idle = 0
    timer = setInterval(() => {
      if (++idle < ticksToStall) return
      stop()
      onStall()
    }, tickMs)
  }
  start()
  return {
    touch() {
      if (!timer) return
      stop()
      start()
    },
    stop
  }
}
