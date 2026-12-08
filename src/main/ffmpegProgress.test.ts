import { afterEach, describe, expect, it, vi } from 'vitest'
import { STALL_MS, createProgressReader, createStallWatchdog, progressFraction, type FfmpegProgress } from './ffmpegProgress'

const block = (us: number, frame: number): string => `frame=${frame}\nout_time_us=${us}\ntotal_size=10\nprogress=continue\n`

describe('createProgressReader', () => {
  it('reads blocks split across chunks and ignores ones that repeat', () => {
    const seen: FfmpegProgress[] = []
    const read = createProgressReader((p) => seen.push(p))
    const text = block(1_500_000, 30) + block(1_500_000, 30) + block(2_000_000, 40)
    read(text.slice(0, 17))
    read(Buffer.from(text.slice(17)))
    expect(seen).toEqual([
      { seconds: 1.5, frame: 30 },
      { seconds: 2, frame: 40 }
    ])
  })

  it('reports no time when ffmpeg gives none', () => {
    const seen: FfmpegProgress[] = []
    createProgressReader((p) => seen.push(p))('frame=3\nout_time_us=N/A\nprogress=continue\n')
    expect(seen).toEqual([{ seconds: null, frame: 3 }])
  })
})

describe('progressFraction', () => {
  it('uses the length, else the frame count, clamped to 0..1', () => {
    expect(progressFraction({ seconds: 5, frame: 1 }, { duration: 10, frameCount: 100 })).toBe(0.5)
    expect(progressFraction({ seconds: null, frame: 25 }, { duration: 10, frameCount: 100 })).toBe(0.25)
    expect(progressFraction({ seconds: 20, frame: null }, { duration: 10, frameCount: null })).toBe(1)
    expect(progressFraction({ seconds: 2, frame: 2 }, { duration: null, frameCount: null })).toBeNull()
  })
})

describe('createStallWatchdog', () => {
  afterEach(() => vi.useRealTimers())

  it('fires only after a quiet spell, and not once stopped', () => {
    vi.useFakeTimers()
    const onStall = vi.fn()
    const watchdog = createStallWatchdog(1000, onStall)
    vi.advanceTimersByTime(900)
    watchdog.touch()
    vi.advanceTimersByTime(900)
    expect(onStall).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    expect(onStall).toHaveBeenCalledTimes(1)

    const other = createStallWatchdog(1000, onStall)
    other.stop()
    other.touch()
    vi.advanceTimersByTime(5000)
    expect(onStall).toHaveBeenCalledTimes(1)
  })

  it('does not count time the PC slept, yet still fails a real stall after 5 awake minutes', () => {
    vi.useFakeTimers()
    const onStall = vi.fn()
    createStallWatchdog(STALL_MS, onStall)
    vi.advanceTimersByTime(60_000)
    // Asleep for an hour: the clock jumps and the overdue timer fires once on waking.
    vi.setSystemTime(Date.now() + 60 * 60_000)
    vi.advanceTimersToNextTimer()
    expect(onStall).not.toHaveBeenCalled()
    vi.advanceTimersByTime(STALL_MS - 60_000 - 20_000)
    expect(onStall).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(onStall).toHaveBeenCalledTimes(1)
  })
})
