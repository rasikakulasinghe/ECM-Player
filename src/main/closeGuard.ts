export interface CloseGuardDeps {
  /** Asks the page whether the window may close (unsaved drawings). */
  ask: () => void
  /** Closes the window; `mayClose` then answers true. */
  close: () => void
  isCrashed: () => boolean
}

/**
 * Closing the main window asks its page first. The window closes without an answer when the page can't give
 * one: not loaded yet, crashed, not responding, or silent for `timeoutMs`.
 */
export function createCloseGuard(deps: CloseGuardDeps, timeoutMs = 5000) {
  let allowed = false
  let ready = false
  let timer: NodeJS.Timeout | null = null
  const stopWaiting = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const force = (): void => {
    allowed = true
    stopWaiting()
    deps.close()
  }
  return {
    /** The window is about to close. False: it must stay open for now, and the page is being asked. */
    mayClose(): boolean {
      if (allowed || !ready || deps.isCrashed()) return true
      deps.ask()
      stopWaiting()
      timer = setTimeout(force, timeoutMs)
      return false
    },
    /** The page is listening. */
    pageReady: (): void => void (ready = true),
    /** The page was replaced or is broken: nothing listens until it says so again. */
    pageGone: (): void => void (ready = false),
    /** The page got the question. From here it may take as long as the user needs. */
    answered: stopWaiting,
    /** The page hangs: close if it is being asked. */
    unresponsive: (): void => {
      if (timer) force()
    },
    force,
    /** The next close needs no question (Windows is shutting down). */
    allow: (): void => void (allowed = true),
    isClosing: (): boolean => allowed,
    dispose: stopWaiting
  }
}

/** Whether a failed load leaves the window without a page: not one inside it, and not one replaced by another load (-3). */
export function pageFailedToLoad(errorCode: number, isMainFrame: boolean): boolean {
  return isMainFrame && errorCode !== -3
}
