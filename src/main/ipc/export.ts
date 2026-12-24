import { BrowserWindow, dialog, ipcMain } from 'electron'
import { exportPreflight, getExportOptions, runExport } from '../export'
import { defaultImportCopyTo, detectConflicts, relinkImportedPackage, runImport, verifyImportPackage } from '../import'
import type {
  ExportPlaylistOption,
  ExportPreflight,
  ExportRequest,
  ExportResult,
  ImportConflicts,
  ImportProgress,
  ImportResolutions,
  ImportRunResult,
  ImportVerifyResult
} from '@shared/types'
import { safeSend } from '../safeSend'
import { createRunningWork, libraryWork } from '../runningWork'

/** Export and import runs. Closing the app asks first while any is; on quit each undoes its own partial work (F20). */
export const transfers = createRunningWork()
export const isTransferActive = transfers.isActive

/** A progress callback that sends to the window (F37) and stops the run once the app is quitting (F20). */
function progressTo<P extends { phase: string }>(getWindow: () => BrowserWindow | null, channel: string): (progress: P) => void {
  return (progress) => {
    transfers.checkpoint(progress.phase)
    safeSend(getWindow(), channel, progress)
  }
}

/** The package check running now: another check, or an import, ends it (N66). */
let packageCheck: AbortController | null = null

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
    transfers.track(() => runExport(request, progressTo(getWindow, 'export:progress'), transfers.signal))
  )

  // Import --------------------------------------------------------------

  ipcMain.handle('import:selectPackageFolder', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose an exported package folder (contains export.json)' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // `run` comes back with every progress message, so the dialog can tell its runs apart (N66).
  ipcMain.handle('import:verify', async (_event, folderPath: string, run: number): Promise<ImportVerifyResult> => {
    packageCheck?.abort()
    const check = new AbortController()
    packageCheck = check
    return verifyImportPackage(folderPath, (progress) => safeSend(getWindow(), 'import:progress', { ...progress, run }), check.signal)
  })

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
    async (_event, folderPath: string, resolutions: ImportResolutions, run: number): Promise<ImportRunResult> => {
      packageCheck?.abort()
      const send = progressTo<ImportProgress>(getWindow, 'import:progress')
      return transfers.track(() => runImport(folderPath, resolutions, (progress) => send({ ...progress, run })))
    }
  )

  ipcMain.handle('import:relink', async (_event, packageId: string, newFolderPath: string): Promise<void> =>
    libraryWork.track(async () => relinkImportedPackage(packageId, newFolderPath))
  )
}
