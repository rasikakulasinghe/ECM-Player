// Electron-free "is the converter busy / has it settled" rules (BUG-REVIEW lifecycle gap, ledger), so quit handling can be tested.

export interface BusyState {
  /** Runs currently inside `runJob`. */
  inFlight: number
  /** Runs paused or canceled that have not exited yet. */
  pausedStopping: number
  canceledStopping: number
  /** Status of every job in the queue. */
  statuses: readonly string[]
}

/** True while jobs are queued, running or still stopping -- closing the app would interrupt them. */
export function isBusy(s: BusyState): boolean {
  return s.inFlight > 0 || s.pausedStopping > 0 || s.canceledStopping > 0 || s.statuses.some((st) => st === 'queued' || st === 'running')
}

export interface SettleWaiters {
  /** Resolves once `notify` is called with nothing in flight, or after `timeoutMs`. Resolves at once when nothing is in flight. */
  wait(inFlight: number, timeoutMs: number): Promise<void>
  /** Call whenever a run finishes: wakes every waiter if nothing is in flight any more. */
  notify(inFlight: number): void
}

export function createSettleWaiters(): SettleWaiters {
  let waiters: Array<() => void> = []
  return {
    wait(inFlight, timeoutMs) {
      if (inFlight === 0) return Promise.resolve()
      return new Promise<void>((resolve) => {
        const timer = setTimeout(done, timeoutMs)
        function done(): void {
          clearTimeout(timer)
          waiters = waiters.filter((w) => w !== done)
          resolve()
        }
        waiters.push(done)
      })
    },
    notify(inFlight) {
      if (inFlight > 0) return
      const woken = waiters
      waiters = []
      for (const w of woken) w()
    }
  }
}
