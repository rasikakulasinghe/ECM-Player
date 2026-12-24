export interface ProjectorWindowState {
  state: () => 'none' | 'open' | 'closing'
  /** Resolves when the closing window is gone. */
  closed: () => Promise<void>
  focus: () => void
  /** Opens a new window; false when it could not. */
  create: (recordingId: number) => boolean
}

/** Opening the projector while the last one is still closing waits for that, then opens a new one (N62). */
export function createProjectorOpener(win: ProjectorWindowState) {
  let latest = 0
  return {
    /** Answers whether the projector is open. */
    async open(recordingId: number): Promise<boolean> {
      const request = ++latest
      if (win.state() === 'closing') {
        await win.closed()
        // Closed again, or asked for another recording, while waiting.
        if (request !== latest) return win.state() === 'open'
      }
      if (win.state() === 'open') {
        win.focus()
        return true
      }
      return win.create(recordingId)
    },
    /** Drops an opening that still waits. */
    cancel: (): void => void latest++
  }
}
