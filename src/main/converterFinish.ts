// Electron-free ordering rule for the end of a Converter run (BUG-REVIEW V-16, E-35).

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
 * `discard` is the only step that deletes the final name, and only once this run has put its copy there:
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
