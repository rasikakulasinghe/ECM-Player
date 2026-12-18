// Electron-free (structural types only) so it can be unit-tested in node.

interface SendTarget {
  isDestroyed(): boolean
  webContents: { isDestroyed(): boolean; send(channel: string, ...args: unknown[]): void }
}

/**
 * F37: sends to a window only while it and its page still exist, and never throws. A progress
 * message to a closed window must not abort (and so undo) the work that sent it.
 */
export function safeSend(win: SendTarget | null | undefined, channel: string, ...args: unknown[]): void {
  try {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send(channel, ...args)
  } catch {
    // The window went away between the check and the send.
  }
}
