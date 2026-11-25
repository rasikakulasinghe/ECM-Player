import { ipcMain } from 'electron'
import { ensurePlayable } from '../ffmpeg'
import { getRecordingById } from '../recordings'
import type { PlayableResult } from '@shared/types'

export function registerPlaybackHandlers(): void {
  ipcMain.handle('playback:ensurePlayable', async (_event, recordingId: number): Promise<PlayableResult> => {
    const recording = getRecordingById(recordingId)
    if (!recording) throw new Error(`Recording ${recordingId} not found`)
    const { path, transcoded } = await ensurePlayable(recording.filePath)
    return { path, transcoded }
  })
}
