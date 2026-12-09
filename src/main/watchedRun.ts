import { STALL_MESSAGE, STALL_MS, createProgressReader, createStallWatchdog, type FfmpegProgress } from './ffmpegProgress'

// Electron-free runner for a long ffmpeg encode: `ffmpeg.ts` supplies the process.

export interface SpawnedRun {
  /** Settles when the process ends; rejects when it fails or its signal aborts it. */
  done: Promise<unknown>
  /** The `-progress` output. */
  stdout: { on: (event: 'data', listener: (chunk: string | Buffer) => void) => unknown } | null
}

/**
 * Runs the process `spawn` starts. Aborting `signal` aborts its signal; so does `STALL_MS` with no
 * progress, which rejects with `STALL_MESSAGE` (CR-53).
 */
export async function runWatched(
  spawn: (signal: AbortSignal) => SpawnedRun,
  options: { signal?: AbortSignal; onProgress?: (progress: FfmpegProgress) => void }
): Promise<void> {
  const run = new AbortController()
  const cancel = (): void => run.abort()
  if (options.signal?.aborted) cancel()
  else options.signal?.addEventListener('abort', cancel, { once: true })
  let stalled = false
  const watchdog = createStallWatchdog(STALL_MS, () => {
    stalled = true
    run.abort()
  })
  try {
    const spawned = spawn(run.signal)
    spawned.stdout?.on(
      'data',
      createProgressReader((progress) => {
        watchdog.touch()
        options.onProgress?.(progress)
      })
    )
    await spawned.done
  } catch (err) {
    if (stalled) throw new Error(STALL_MESSAGE)
    throw err
  } finally {
    watchdog.stop()
    options.signal?.removeEventListener('abort', cancel)
  }
}
