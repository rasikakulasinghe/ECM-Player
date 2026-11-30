import { ipcMain } from 'electron'
import { ensurePlayable } from '../ffmpeg'
import { getRecordingById } from '../recordings'
import { pictureShortcut } from '../playableSource'
import type { PlayableResult } from '@shared/types'

/** Pictures play as-is -- never through the video transcode. */
async function playableFor(recordingId: number, signal?: AbortSignal): Promise<PlayableResult> {
  const recording = getRecordingById(recordingId)
  if (!recording) throw new Error(`Recording ${recordingId} not found`)
  const picture = pictureShortcut(recording)
  if (picture) return picture
  const { path, transcoded } = await ensurePlayable(recording.filePath, signal)
  return { path, transcoded }
}

export function registerPlaybackHandlers(): void {
  // In-flight chooser previews, by the renderer's token; each entry is removed when its call settles.
  const previews = new Map<string, AbortController>()

  ipcMain.handle('playback:ensurePlayable', (_event, recordingId: number): Promise<PlayableResult> => playableFor(recordingId))

  ipcMain.handle('playback:preview', async (_event, recordingId: number, token: string): Promise<PlayableResult> => {
    const controller = new AbortController()
    previews.set(token, controller)
    try {
      return await playableFor(recordingId, controller.signal)
    } finally {
      if (previews.get(token) === controller) previews.delete(token)
    }
  })

  ipcMain.on('playback:cancelPreview', (_event, token: string) => {
    previews.get(token)?.abort()
    previews.delete(token)
  })
}
