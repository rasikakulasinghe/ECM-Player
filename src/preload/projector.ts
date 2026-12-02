import { contextBridge, ipcRenderer } from 'electron'
import type { AppSettings, PatientTreeNode, PlayableResult, ProjectorSyncPayload, Recording } from '@shared/types'

// The projector window shows patient media to an audience, so it gets only the few calls it needs
// (BUG-REVIEW A-44) -- not the full `window.api` of the main window.
const api = {
  settings: {
    get: () => ipcRenderer.invoke('settings:get') as Promise<AppSettings>
  },
  library: {
    getPatientTree: () => ipcRenderer.invoke('library:getPatientTree') as Promise<PatientTreeNode[]>,
    getRecording: (recordingId: number) => ipcRenderer.invoke('library:getRecording', recordingId) as Promise<Recording | null>
  },
  playback: {
    preview: (recordingId: number, token: string) =>
      ipcRenderer.invoke('playback:preview', recordingId, token) as Promise<PlayableResult>,
    cancelPreview: (token: string) => ipcRenderer.send('playback:cancelPreview', token)
  },
  projector: {
    onSync: (cb: (payload: ProjectorSyncPayload) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: ProjectorSyncPayload): void => cb(payload)
      ipcRenderer.on('projector:sync', listener)
      return () => ipcRenderer.removeListener('projector:sync', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
