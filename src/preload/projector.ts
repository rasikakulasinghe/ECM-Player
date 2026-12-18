import { contextBridge, ipcRenderer } from 'electron'
import { createLatch } from './syncLatch'
import type { HevcSupport, PlayableResult, ProjectorApi, ProjectorHeader, ProjectorSettings, ProjectorSyncPayload, Recording } from '@shared/types'

// The latest sync, kept from the start: one sent before the page subscribed (the window was still
// loading while the user opened another file or blanked the screen) must not be lost.
const syncLatch = createLatch<ProjectorSyncPayload>()
ipcRenderer.on('projector:sync', (_event, payload: ProjectorSyncPayload) => syncLatch.push(payload))

// The projector window shows patient media to an audience, so it gets only the few calls it needs
// (BUG-REVIEW A-44) -- not the full `window.api` of the main window.
const api = {
  library: {
    getRecording: (recordingId: number) => ipcRenderer.invoke('library:getRecording', recordingId) as Promise<Recording | null>
  },
  playback: {
    preview: (recordingId: number, token: string, hevc?: HevcSupport) =>
      ipcRenderer.invoke('playback:preview', recordingId, token, hevc) as Promise<PlayableResult>,
    cancelPreview: (token: string) => ipcRenderer.send('playback:cancelPreview', token)
  },
  projector: {
    onSync: (cb: (payload: ProjectorSyncPayload) => void) => syncLatch.subscribe(cb),
    settings: () => ipcRenderer.invoke('projector:settings') as Promise<ProjectorSettings>,
    headerFor: (recordingId: number, hideNames: boolean) =>
      ipcRenderer.invoke('projector:headerFor', recordingId, hideNames) as Promise<ProjectorHeader | null>
  }
} satisfies ProjectorApi

contextBridge.exposeInMainWorld('api', api)
