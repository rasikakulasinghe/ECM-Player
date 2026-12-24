import { BrowserWindow, dialog, ipcMain } from 'electron'
import * as playlists from '../playlists'
import { findRelinkCandidates } from '../import'
import { libraryWork } from '../runningWork'
import { assertId } from '../captureInput'
import { assertSnapshotItems } from '../playlistRows'
import type {
  FolderPreviewResult,
  LinkedFolderScanResult,
  PlaylistDetail,
  PlaylistItemNode,
  PlaylistSummary,
  RelinkResult
} from '@shared/types'

export function registerPlaylistHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('playlists:list', (): PlaylistSummary[] => playlists.listPlaylists())

  ipcMain.handle('playlists:getTree', (_event, playlistId: number, options?: { includeHidden?: boolean }): Promise<PlaylistDetail> =>
    playlists.getPlaylistTreeChecked(playlistId, options?.includeHidden === true)
  )

  ipcMain.handle('playlists:create', (_event, name: string): PlaylistSummary => playlists.createPlaylist(name))

  ipcMain.handle('playlists:rename', (_event, playlistId: number, name: string): void =>
    playlists.renamePlaylist(playlistId, name)
  )

  ipcMain.handle('playlists:remove', (_event, playlistId: number): void => playlists.removePlaylist(playlistId))

  ipcMain.handle(
    'playlists:addRecording',
    (_event, playlistId: number, recordingId: number, parentGroupId: number | null): void =>
      playlists.addRecordingToPlaylist(playlistId, recordingId, parentGroupId)
  )

  ipcMain.handle(
    'playlists:insertRecordingAfter',
    (_event, playlistId: number, afterRecordingId: number, recordingId: number, occurrence: number): void =>
      playlists.insertRecordingAfter(playlistId, afterRecordingId, recordingId, occurrence)
  )

  ipcMain.handle(
    'playlists:addGroup',
    (_event, playlistId: number, parentGroupId: number | null, name: string): PlaylistItemNode =>
      playlists.addGroup(playlistId, parentGroupId, name)
  )

  ipcMain.handle('playlists:renameItem', (_event, itemId: number, name: string): void =>
    playlists.renameItem(itemId, name)
  )

  ipcMain.handle('playlists:removeItem', (_event, itemId: number): void => playlists.removeItem(itemId))

  ipcMain.handle('playlists:restoreItems', (_event, playlistId: unknown, parentGroupId: unknown, items: unknown): string[] => {
    assertId(playlistId)
    if (parentGroupId !== null) assertId(parentGroupId)
    assertSnapshotItems(items)
    return playlists.restoreItems(playlistId, parentGroupId, items)
  })

  ipcMain.handle('playlists:moveItem', (_event, itemId: number, direction: 'up' | 'down'): void =>
    playlists.moveItem(itemId, direction)
  )

  ipcMain.handle('playlists:moveItemToGroup', (_event, itemId: unknown, newParentGroupId: unknown, beforeItemId?: unknown): void => {
    if (typeof itemId !== 'number' || !Number.isInteger(itemId)) throw new Error('Invalid playlist item.')
    if (newParentGroupId !== null && (typeof newParentGroupId !== 'number' || !Number.isInteger(newParentGroupId))) throw new Error('Invalid group.')
    if (beforeItemId != null && (typeof beforeItemId !== 'number' || !Number.isInteger(beforeItemId))) throw new Error('Invalid playlist item.')
    playlists.moveItemToGroup(itemId, newParentGroupId, beforeItemId)
  })

  ipcMain.handle(
    'playlists:addLinkedFolder',
    async (_event, playlistId: number, parentGroupId: number | null, folderPath: string): Promise<LinkedFolderScanResult> =>
      libraryWork.track(async () => playlists.addLinkedFolder(playlistId, parentGroupId, folderPath))
  )

  ipcMain.handle(
    'playlists:rescanLinkedFolder',
    async (_event, itemId: number): Promise<LinkedFolderScanResult> =>
      libraryWork.track(async () => playlists.rescanLinkedFolder(itemId))
  )

  ipcMain.handle('playlists:previewFolder', async (_event, folderPath: string): Promise<FolderPreviewResult> =>
    playlists.previewFolder(folderPath)
  )

  ipcMain.handle('playlists:clearNewBadges', (_event, playlistId: number): void =>
    playlists.clearNewBadges(playlistId)
  )

  ipcMain.handle('playlists:selectFolder', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose a folder to link' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // Relink (shared by Playlists' linked folders and imported packages) ---

  ipcMain.handle(
    'playlists:relinkFolder',
    async (_event, itemId: number, newFolderPath: string): Promise<LinkedFolderScanResult> =>
      libraryWork.track(async () => playlists.relinkFolder(itemId, newFolderPath))
  )

  ipcMain.handle('playlists:findRelinkCandidates', (_event, deadPath: string): Promise<RelinkResult> =>
    findRelinkCandidates(deadPath)
  )
}
