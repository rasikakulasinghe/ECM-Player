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

// Export / import runs in progress -- closing the app asks first while any is.
let activeTransfers = 0

/** True while an export or import run is in progress. */
export function isTransferActive(): boolean {
  return activeTransfers > 0
}

async function tracked<T>(work: () => Promise<T>): Promise<T> {
  activeTransfers++
  try {
    return await work()
  } finally {
    activeTransfers--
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
    tracked(() => runExport(request, (progress) => getWindow()?.webContents.send('export:progress', progress)))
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
    verifyImportPackage(folderPath, (progress) => getWindow()?.webContents.send('import:progress', progress))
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
      tracked(() => runImport(folderPath, resolutions, (progress) => getWindow()?.webContents.send('import:progress', progress)))
  )

  ipcMain.handle('import:relink', async (_event, packageId: string, newFolderPath: string): Promise<void> =>
    relinkImportedPackage(packageId, newFolderPath)
  )
}
