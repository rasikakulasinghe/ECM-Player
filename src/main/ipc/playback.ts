import { ipcMain } from 'electron'
import { ensurePlayable } from '../ffmpeg'
import { getRecordingById } from '../recordings'
import { pictureShortcut } from '../playableSource'
import { createPreviewRegistry } from '../previewRegistry'
import type { PlayableResult } from '@shared/types'

/** Pictures play as-is -- never through the video transcode. */
async function playableFor(recordingId: number, hevc: boolean, signal?: AbortSignal): Promise<PlayableResult> {
  const recording = getRecordingById(recordingId)
  if (!recording) throw new Error(`Recording ${recordingId} not found`)
  const picture = pictureShortcut(recording)
  if (picture) return picture
  const { path, transcoded } = await ensurePlayable(recording.filePath, signal, hevc)
  return { path, transcoded }
}

export function registerPlaybackHandlers(): void {
  // In-flight chooser previews, by the renderer's token; each entry is removed when its call settles.
  const previews = createPreviewRegistry()

  ipcMain.handle('playback:ensurePlayable', (_event, recordingId: number, hevc?: boolean): Promise<PlayableResult> => playableFor(recordingId, hevc === true))

  ipcMain.handle('playback:preview', async (_event, recordingId: number, token: string, hevc?: boolean): Promise<PlayableResult> => {
    const controller = previews.start(token)
    try {
      return await playableFor(recordingId, hevc === true, controller.signal)
    } finally {
      previews.finish(token, controller)
    }
  })

  ipcMain.on('playback:cancelPreview', (_event, token: string) => {
    previews.cancel(token)
  })
}
