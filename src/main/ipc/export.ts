import { BrowserWindow, dialog, ipcMain } from 'electron'
import { exportPreflight, getExportOptions, runExport } from '../export'
import { defaultImportCopyTo, detectConflicts, relinkImportedPackage, runImport, verifyImportPackage } from '../import'
import type {
  ExportPlaylistOption,
  ExportPreflight,
  ExportRequest,
  ExportResult,
  ImportConflicts,
  ImportResolutions,
  ImportRunResult,
  ImportVerifyResult
} from '@shared/types'
import { safeSend } from '../safeSend'

// Export / import runs in progress -- closing the app asks first while any is.
let activeTransfers = 0
const runningTransfers = new Set<Promise<unknown>>()
/** Set on quit: the next progress step of every run throws, so each run undoes its own partial work (F20). */
let stopping = false
/** Aborted on quit too: ends a video copy ffmpeg is in the middle of. */
const stopSignal = new AbortController()

/** True while an export or import run is in progress. */
export function isTransferActive(): boolean {
  return activeTransfers > 0
}

/**
 * F20: on quit, stops every export/import run at its next progress step (each run then removes its
 * own unfinished folder) and waits up to `timeoutMs` for them to finish, so the quit sweep never
 * deletes a folder a copy is still writing into.
 */
export async function stopTransfers(timeoutMs: number): Promise<void> {
  stopping = true
  stopSignal.abort()
  if (runningTransfers.size === 0) return
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.allSettled([...runningTransfers]),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs)
    })
  ])
  if (timer) clearTimeout(timer)
}

async function tracked<T>(work: () => Promise<T>): Promise<T> {
  if (stopping) throw new Error('ECM Player is closing.')
  activeTransfers++
  const run = work()
  runningTransfers.add(run)
  try {
    return await run
  } finally {
    runningTransfers.delete(run)
    activeTransfers--
  }
}

/** A progress callback that sends to the window (F37) and stops the run once the app is quitting (F20). */
function progressTo<P extends { phase: string }>(getWindow: () => BrowserWindow | null, channel: string): (progress: P) => void {
  return (progress) => {
    // 'done' is sent once everything is written (an export then only renames its folder): never turn that into a failure.
    if (stopping && progress.phase !== 'done') throw new Error('Stopped because ECM Player is closing.')
    safeSend(getWindow(), channel, progress)
  }
}

export function registerExportHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('export:estimate', (): ExportPlaylistOption[] => getExportOptions())

  ipcMain.handle('export:selectDestination', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose where to save the export' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('export:preflight', (_event, destinationFolder: string | null, playlistIds: number[], excludedItemIds?: number[]): ExportPreflight =>
    exportPreflight(destinationFolder, playlistIds, excludedItemIds)
  )
  ipcMain.handle('export:run', async (_event, request: ExportRequest): Promise<ExportResult> =>
    tracked(() => runExport(request, progressTo(getWindow, 'export:progress'), stopSignal.signal))
  )

  // Import --------------------------------------------------------------

  ipcMain.handle('import:selectPackageFolder', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose an exported package folder (contains export.json)' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('import:verify', async (_event, folderPath: string): Promise<ImportVerifyResult> =>
    verifyImportPackage(folderPath, (progress) => safeSend(getWindow(), 'import:progress', progress))
  )

  ipcMain.handle('import:resolveConflicts', async (_event, folderPath: string): Promise<ImportConflicts> =>
    detectConflicts(folderPath)
  )

  ipcMain.handle('import:defaultCopyTo', (): string => defaultImportCopyTo())
  ipcMain.handle('import:selectCopyTo', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { title: 'Keep the imported videos in…', properties: ['openDirectory' as const, 'createDirectory' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]
  })
  ipcMain.handle(
    'import:run',
    async (_event, folderPath: string, resolutions: ImportResolutions): Promise<ImportRunResult> =>
      tracked(() => runImport(folderPath, resolutions, progressTo(getWindow, 'import:progress')))
  )

  ipcMain.handle('import:relink', async (_event, packageId: string, newFolderPath: string): Promise<void> =>
    relinkImportedPackage(packageId, newFolderPath)
  )
}
