// Electron-free ordering rule for the end of a Converter run (BUG-REVIEW V-16, E-35).

export interface FinishSteps {
  /** The user paused or canceled this run (even if ffmpeg had already finished). */
  stopRequested: () => boolean
  /** Moves the finished `.part` copy to its final name. May throw. */
  rename: () => void | Promise<void>
  /** Records the finished copy on the job (done, 100 %, output path). */
  markDone: () => void
  /** Links the copy into the library; its own failure is handled by the caller. */
  link: () => Promise<void>
}

/**
 * A stop that landed during the conversion wins: nothing is renamed, marked done or linked, and the
 * caller's settle step discards the copy. Otherwise rename, then mark done, then link, in that order.
 */
export async function finishConversion(steps: FinishSteps): Promise<'stopped' | 'done'> {
  if (steps.stopRequested()) return 'stopped'
  await steps.rename()
  steps.markDone()
  await steps.link()
  return 'done'
}
