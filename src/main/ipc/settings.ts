import { BrowserWindow, dialog, ipcMain } from 'electron'
import { getDb, getSetting, setSetting } from '../db'
import { readSettings, writeResume, writeSettings } from '../settingsCodec'
import type { AppSettings, AppSettingsUpdate } from '@shared/types'

export function registerSettingsHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('settings:get', (): AppSettings => readSettings(getSetting))

  ipcMain.handle('settings:update', (_event, partial: AppSettingsUpdate): AppSettings => {
    // One transaction: one persist, and a multi-key update lands all-or-nothing.
    getDb().transaction(() => writeSettings(setSetting, partial))
    return readSettings(getSetting)
  })

  ipcMain.handle('settings:setResume', (_event, recordingId: number | null, positionSeconds: number): void => {
    getDb().transaction(() => writeResume(setSetting, recordingId, positionSeconds))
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

  ipcMain.handle('settings:pickFolder', async (_event, title: string): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: title || 'Choose a folder' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
}
