import { stat } from 'node:fs/promises'
import { type BrowserWindow, dialog, type OpenDialogOptions } from 'electron'
import { getSetting, setSetting } from './db'
import { openAt, rememberPicked } from './lastFolder'

const isFolder = (path: string): Promise<boolean> =>
  stat(path).then(
    (s) => s.isDirectory(),
    () => false
  )
const settings = { get: getSetting, set: setSetting }

/** Every "choose a file or folder" window: opens where the last one was used. Empty when cancelled. */
export async function pickPaths(win: BrowserWindow | null, options: OpenDialogOptions): Promise<string[]> {
  const at = { ...(await openAt(settings, isFolder)), ...options }
  // Closed while the folder was looked for.
  if (win?.isDestroyed()) return []
  const result = win ? await dialog.showOpenDialog(win, at) : await dialog.showOpenDialog(at)
  if (result.canceled) return []
  rememberPicked(settings, result.filePaths)
  return result.filePaths
}
