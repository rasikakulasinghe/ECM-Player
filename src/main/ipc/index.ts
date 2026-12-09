import type { BrowserWindow } from 'electron'
import { registerLibraryHandlers } from './library'
import { registerPlaybackHandlers } from './playback'
import { registerMarkHandlers } from './marks'
import { registerVideoNoteHandlers } from './videoNotes'
import { registerAnnotationsHandlers } from './annotations'
import { registerSettingsHandlers } from './settings'
import { registerPlaylistHandlers } from './playlists'
import { registerExportHandlers } from './export'
import { registerConverterHandlers } from './converter'
import { registerProjectorHandlers } from './projector'

export function registerAllIpcHandlers(getWindow: () => BrowserWindow | null): void {
  registerLibraryHandlers()
  registerPlaybackHandlers()
  registerMarkHandlers()
  registerVideoNoteHandlers()
  registerAnnotationsHandlers()
  registerSettingsHandlers(getWindow)
  registerPlaylistHandlers(getWindow)
  registerExportHandlers(getWindow)
  registerConverterHandlers(getWindow)
  registerProjectorHandlers(getWindow)
}
