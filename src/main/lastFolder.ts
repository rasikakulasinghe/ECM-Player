import { dirname } from 'node:path'

const LAST_FOLDER_KEY = 'last_picked_folder'

interface Settings {
  get: (key: string) => string | null
  set: (key: string, value: string) => void
}

/**
 * Where a file or folder window opens: Electron 43 and later start in Downloads unless told, and no longer remember.
 * A folder that is gone gives the nearest one above it: Windows would put the gone name (maybe a patient's) in the
 * name box. Nothing when none answers in time, such as a share that is offline.
 */
export async function openAt(settings: Settings, isFolder: (path: string) => Promise<boolean>, timeoutMs = 1000): Promise<{ defaultPath?: string }> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs)
  })
  try {
    const folder = settings.get(LAST_FOLDER_KEY)
    const found = folder ? await Promise.race([nearestFolder(folder, isFolder), late]) : null
    return found ? { defaultPath: found } : {}
  } catch {
    return {}
  } finally {
    clearTimeout(timer)
  }
}

async function nearestFolder(path: string, isFolder: (path: string) => Promise<boolean>): Promise<string | null> {
  for (let at = path; ; at = dirname(at)) {
    if (await isFolder(at)) return at
    if (dirname(at) === at) return null
  }
}

/** Remembers the folder the picked files or folder are in. What was picked counts, also when this can't be saved. */
export function rememberPicked(settings: Settings, paths: readonly string[]): void {
  if (paths.length === 0) return
  try {
    const folder = dirname(paths[0])
    if (folder !== settings.get(LAST_FOLDER_KEY)) settings.set(LAST_FOLDER_KEY, folder)
  } catch (err) {
    console.warn('[dialog] could not remember the folder:', err)
  }
}
