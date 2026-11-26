import { BrowserWindow, dialog, ipcMain } from 'electron'
import { getExportOptions, runExport } from '../export'
import type { ExportPlaylistOption, ExportRequest, ExportResult } from '@shared/types'

export function registerExportHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('export:estimate', (): ExportPlaylistOption[] => getExportOptions())

  ipcMain.handle('export:selectDestination', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose where to save the export' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('export:run', async (_event, request: ExportRequest): Promise<ExportResult> => runExport(request))
}
