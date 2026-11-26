import { BrowserWindow, dialog, ipcMain } from 'electron'
import { getSetting, setSetting } from '../db'
import type { AppSettings } from '@shared/types'

export function registerSettingsHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('settings:get', (): AppSettings => {
    const lastRecordingId = getSetting('last_recording_id')
    const lastPositionSeconds = getSetting('last_position_seconds')
    return {
      rootFolder: getSetting('root_folder'),
      lastRecordingId: lastRecordingId ? Number(lastRecordingId) : null,
      lastPositionSeconds: lastPositionSeconds ? Number(lastPositionSeconds) : null
    }
  })

  ipcMain.handle('settings:setResume', (_event, recordingId: number | null, positionSeconds: number): void => {
    setSetting('last_recording_id', recordingId ? String(recordingId) : '')
    setSetting('last_position_seconds', recordingId ? String(positionSeconds) : '0')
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
