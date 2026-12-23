import { BrowserWindow, dialog, ipcMain } from 'electron'
import { getDb, getSetting, setSetting } from '../db'
import { readSettings, writeResume, writeSettings } from '../settingsCodec'
import { addSource, checkNewSource, insertSource, readSourceFolders, removeSource, samePath, SOURCE_FOLDERS_KEY } from '../sourceFolders'
import type { AddSourceFolderResult, AppSettings, AppSettingsUpdate, RemoveSourceFolderResult } from '@shared/types'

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

  const saveSources = (list: string[]): void => setSetting(SOURCE_FOLDERS_KEY, JSON.stringify(list))

  // Guide §1 Sources › Add folder…: the picked folder joins the list unless it is already a source,
  // lies inside one, or holds one (M2). The renderer then scans it.
  ipcMain.handle('settings:addSourceFolder', async (): Promise<AddSourceFolderResult> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Add a folder that holds your patient folders' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const list = readSourceFolders(getSetting)
    if (result.canceled || result.filePaths.length === 0) return { sourceFolders: list, added: null, refused: null }
    const folder = result.filePaths[0]
    const { list: next, refused } = addSource(list, folder)
    if (refused) return { sourceFolders: list, added: null, refused }
    saveSources(next)
    return { sourceFolders: next, added: folder, refused: null }
  })

  // Sources › ×: only the list changes. The source's visits are hidden when the tree is built; no
  // file, visit, bookmark, note or drawing is deleted (M3).
  ipcMain.handle('settings:removeSourceFolder', (_event, path: unknown): RemoveSourceFolderResult => {
    if (typeof path !== 'string' || !path) throw new Error('Expected a folder path.')
    const { list, index } = removeSource(readSourceFolders(getSetting), path)
    if (index >= 0) saveSources(list)
    return { sourceFolders: list, index }
  })

  // Undo of a removal: back at its old place, unless a source added meanwhile now overlaps it.
  ipcMain.handle('settings:restoreSourceFolder', (_event, path: unknown, index: unknown): string[] => {
    if (typeof path !== 'string' || !path) throw new Error('Expected a folder path.')
    if (typeof index !== 'number' || !Number.isInteger(index)) throw new Error('Expected a list position.')
    const list = readSourceFolders(getSetting)
    const refused = checkNewSource(list, path)
    if (refused && !list.some((source) => samePath(source, path))) throw new Error(refused)
    const next = insertSource(list, path, index)
    saveSources(next)
    return next
  })

  ipcMain.handle('settings:pickFolder', async (_event, title: string): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: title || 'Choose a folder' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
}
