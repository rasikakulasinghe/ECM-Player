import { BrowserWindow, dialog, ipcMain } from 'electron'
import { getSetting, setSetting } from '../db'
import type { AppSettings } from '@shared/types'

export function registerSettingsHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('settings:get', (): AppSettings => {
    return { rootFolder: getSetting('root_folder') }
  })

  ipcMain.handle('settings:selectRootFolder', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose your cardiac data folder' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    const folder = result.filePaths[0]
    setSetting('root_folder', folder)
    return folder
  })
}
