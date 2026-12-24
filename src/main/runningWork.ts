export interface RunningWork {
  track: <T>(work: () => Promise<T>) => Promise<T>
  isActive: () => boolean
  signal: AbortSignal
  stop: () => void
  checkpoint: (phase: string) => void
  settle: (timeoutMs: number) => Promise<void>
}

/**
 * Work that quitting must wait for: exports and imports, picture saves, scans and added files. Once
 * stopped, nothing new starts, and the runs that ask `checkpoint` end at their next step (F20, N59).
 */
export function createRunningWork(): RunningWork {
  const running = new Set<Promise<unknown>>()
  const stopped = new AbortController()
  return {
    async track<T>(work: () => Promise<T>): Promise<T> {
      if (stopped.signal.aborted) throw new Error('ECM Player is closing.')
      const run = work()
      running.add(run)
      try {
        return await run
      } finally {
        running.delete(run)
      }
    },
    isActive: (): boolean => running.size > 0,
    /** Aborted by `stop`. */
    signal: stopped.signal,
    stop: (): void => stopped.abort(),
    /**
     * Throws once stopped, so a run undoes its own partial work. Never at 'done': everything is written by
     * then (an export only renames its folder), and that must not turn into a failure.
     */
    checkpoint(phase: string): void {
      if (stopped.signal.aborted && phase !== 'done') throw new Error('Stopped because ECM Player is closing.')
    },
    /** Resolves once everything running has ended, or after `timeoutMs`. */
    async settle(timeoutMs: number): Promise<void> {
      if (running.size === 0) return
      let timer: NodeJS.Timeout | undefined
      await Promise.race([
        Promise.allSettled([...running]),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs)
        })
      ])
      clearTimeout(timer)
    }
  }
}

/** Picture saves, scans and files being added. Quitting waits for them without asking: they end by themselves. */
export const libraryWork = createRunningWork()
