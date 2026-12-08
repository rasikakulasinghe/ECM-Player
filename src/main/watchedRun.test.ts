import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STALL_MESSAGE, STALL_MS } from './ffmpegProgress'
import { runWatched, type SpawnedRun } from './watchedRun'

/** A process that runs until it is told to finish or its signal kills it. */
function fakeProcess() {
  let emit: (chunk: string) => void = () => {}
  let finish: () => void = () => {}
  let killed = false
  const spawn = (signal: AbortSignal): SpawnedRun => ({
    done: new Promise<void>((resolve, reject) => {
      finish = resolve
      const kill = (): void => {
        killed = true
        reject(new Error('killed'))
      }
      if (signal.aborted) kill()
      else signal.addEventListener('abort', kill)
    }),
    stdout: { on: (_event, listener) => (emit = listener) }
  })
  return {
    spawn,
    progress: (frame: number) => emit(`frame=${frame}\nprogress=continue\n`),
    finish: () => finish(),
    killed: () => killed
  }
}

describe('runWatched', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("kills the run when the caller aborts, passing the process's own error on", async () => {
    const process = fakeProcess()
    const abort = new AbortController()
    const run = expect(runWatched(process.spawn, { signal: abort.signal })).rejects.toThrow('killed')
    abort.abort()
    await run
    expect(process.killed()).toBe(true)
  })

  it('gives a run that keeps progressing all the time it needs', async () => {
    const process = fakeProcess()
    const frames: (number | null)[] = []
    const run = runWatched(process.spawn, { onProgress: (p) => frames.push(p.frame) })
    for (let frame = 1; frame <= 3; frame++) {
      await vi.advanceTimersByTimeAsync(STALL_MS - 1)
      process.progress(frame)
    }
    expect(process.killed()).toBe(false)
    process.finish()
    await expect(run).resolves.toBeUndefined()
    expect(frames).toEqual([1, 2, 3])
  })

  it('ends a stalled run with the stall message', async () => {
    const process = fakeProcess()
    const run = expect(runWatched(process.spawn, {})).rejects.toThrow(STALL_MESSAGE)
    await vi.advanceTimersByTimeAsync(STALL_MS)
    await run
    expect(process.killed()).toBe(true)
  })
})
