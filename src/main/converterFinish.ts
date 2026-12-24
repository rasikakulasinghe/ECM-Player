import { rm } from 'node:fs/promises'
import { registerPartial, unregisterPartial } from './partials'
import { renameWithRetry } from './renameRetry'

// Electron-free rules for the end of a Converter run (BUG-REVIEW V-16, E-35).

export interface FinishSteps {
  /** The user paused or canceled this run (even if ffmpeg had already finished). */
  stopRequested: () => boolean
  /** Moves the finished `.part` copy to its final name. May throw. */
  rename: () => void | Promise<void>
  /** Removes the copy again after `rename` gave it its final name. Must not throw. */
  discard: () => void | Promise<void>
  /** Records the finished copy on the job (done, 100 %, output path). */
  markDone: () => void
  /** Links the copy into the library; its own failure is handled by the caller. */
  link: () => Promise<void>
}

/**
 * A stop that landed during the conversion wins: nothing is renamed, marked done or linked, and the
 * caller's settle step discards the `.part` copy. Otherwise rename, then mark done, then link, in that order.
 * The rename can wait for a scanner to let go of the file, so a stop is looked for again after it (N29).
 * `discard` is the only step that touches the final name, and only once this run has put its copy there:
 * before that, a file of that name is someone else's (N28).
 */
export async function finishConversion(steps: FinishSteps): Promise<'stopped' | 'done'> {
  if (steps.stopRequested()) return 'stopped'
  await steps.rename()
  if (steps.stopRequested()) {
    await steps.discard()
    return 'stopped'
  }
  steps.markDone()
  await steps.link()
  return 'done'
}

/**
 * Takes a stopped run's copy back from its final name: it gets its own `.part` name again, which the
 * caller then removes as any other partial, at the latest on the next start. Returns whether it did. The
 * final name itself is never registered for removal: by then it may be another program's file (N28).
 * When the copy can't be moved it is deleted where it is, or, if still locked, left there.
 */
export async function takeBackCopy(outputPath: string, partialPath: string, rename: typeof renameWithRetry = renameWithRetry): Promise<boolean> {
  registerPartial(partialPath)
  try {
    await rename(outputPath, partialPath)
    return true
  } catch {
    unregisterPartial(partialPath)
    await rm(outputPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
    return false
  }
}
