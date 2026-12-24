export interface QuitSteps {
  /** Something still runs that must end first. */
  isBusy: () => boolean
  /** Stops what runs. Converter jobs are kept for the next start (D1). */
  stop: () => void
  /** Waits, for a limited time, until it has stopped. */
  settle: () => Promise<unknown>
  save: () => void
  sweepPartials: () => void
  /** Copies of discs hold patient images: none outlives the session (A-40). */
  removeDiscCopies: () => void
  relaunch: () => void
  quit: () => void
}

/**
 * What happens on every way out (guide §17, F20): stop, wait, save, remove unfinished files, remove disc
 * copies. One step failing never skips the next; what could not be removed is removed at the next start.
 */
export function createQuitCleanup(steps: QuitSteps) {
  let state: 'open' | 'cleaning' | 'done' = 'open'
  let startAgain = false
  const attempt = (step: () => void): void => {
    try {
      step()
    } catch (err) {
      console.error('[quit]', err)
    }
  }
  const finish = (): void => {
    attempt(steps.save)
    attempt(steps.sweepPartials)
    attempt(steps.removeDiscCopies)
    if (startAgain) attempt(steps.relaunch)
    state = 'done'
  }
  return {
    /** The app is about to quit. True: it may. False: it must wait, and quits by itself afterwards. */
    beforeQuit(): boolean {
      if (state !== 'open') return state === 'done'
      const busy = steps.isBusy()
      attempt(steps.stop)
      if (!busy) {
        finish()
        return true
      }
      state = 'cleaning'
      void Promise.resolve()
        .then(steps.settle)
        .catch((err: unknown) => console.error('[quit]', err))
        .then(() => {
          finish()
          steps.quit()
        })
      return false
    },
    /** Windows is shutting down: it sends no quit and waits for nothing, so only what matters most (N60). */
    endSession(): void {
      attempt(steps.stop)
      attempt(steps.save)
      attempt(steps.removeDiscCopies)
    },
    /** The app was started again. True while it is closing: it then opens again once closed (N70). */
    startedAgain(): boolean {
      if (state === 'open') return false
      startAgain = true
      return true
    }
  }
}
