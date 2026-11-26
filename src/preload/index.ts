import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppSettings,
  ExportPlaylistOption,
  ExportRequest,
  ExportResult,
  LinkedFolderScanResult,
  Mark,
  PatientTreeNode,
  PlayableResult,
  PlaylistDetail,
  PlaylistItemNode,
  PlaylistSummary,
  PreloadApi,
  ProjectorSyncPayload,
  Recording,
  ScanResult,
  StudyType,
  VideoNote
} from '@shared/types'

const api: PreloadApi = {
  windowControls: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close')
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get') as Promise<AppSettings>,
    selectRootFolder: () => ipcRenderer.invoke('settings:selectRootFolder') as Promise<string | null>,
    setResume: (recordingId, positionSeconds) =>
      ipcRenderer.invoke('settings:setResume', recordingId, positionSeconds) as Promise<void>
  },
  library: {
    scan: () => ipcRenderer.invoke('library:scan') as Promise<ScanResult>,
    getPatientTree: () => ipcRenderer.invoke('library:getPatientTree') as Promise<PatientTreeNode[]>,
    setStudyType: (recordingId: number, studyType: StudyType) =>
      ipcRenderer.invoke('library:setStudyType', recordingId, studyType) as Promise<void>,
    getRecording: (recordingId: number) => ipcRenderer.invoke('library:getRecording', recordingId) as Promise<Recording | null>,
    saveCapture: (recordingId: number, frame: number, pngData: ArrayBuffer) =>
      ipcRenderer.invoke('library:saveCapture', recordingId, frame, pngData) as Promise<{ path: string }>,
    saveAnnotatedFrame: (recordingId: number, frame: number, pngData: ArrayBuffer) =>
      ipcRenderer.invoke('library:saveAnnotatedFrame', recordingId, frame, pngData) as Promise<{ path: string }>,
    saveCompareFrame: (recordingId: number, frame: number, pngData: ArrayBuffer) =>
      ipcRenderer.invoke('library:saveCompareFrame', recordingId, frame, pngData) as Promise<{ path: string }>
  },
  playback: {
    ensurePlayable: (recordingId: number) =>
      ipcRenderer.invoke('playback:ensurePlayable', recordingId) as Promise<PlayableResult>
  },
  marks: {
    list: () => ipcRenderer.invoke('marks:list') as Promise<Mark[]>,
    add: (kind, refId, note) => ipcRenderer.invoke('marks:add', kind, refId, note) as Promise<Mark>,
    update: (id, note) => ipcRenderer.invoke('marks:update', id, note) as Promise<void>,
    remove: (id) => ipcRenderer.invoke('marks:remove', id) as Promise<void>
  },
  videoNotes: {
    list: (recordingId) => ipcRenderer.invoke('videoNotes:list', recordingId) as Promise<VideoNote[]>,
    add: (recordingId, frame, note) =>
      ipcRenderer.invoke('videoNotes:add', recordingId, frame, note) as Promise<VideoNote>,
    update: (id, note) => ipcRenderer.invoke('videoNotes:update', id, note) as Promise<void>,
    remove: (id) => ipcRenderer.invoke('videoNotes:remove', id) as Promise<void>
  },
  playlists: {
    list: () => ipcRenderer.invoke('playlists:list') as Promise<PlaylistSummary[]>,
    getTree: (playlistId) => ipcRenderer.invoke('playlists:getTree', playlistId) as Promise<PlaylistDetail>,
    create: (name) => ipcRenderer.invoke('playlists:create', name) as Promise<PlaylistSummary>,
    rename: (playlistId, name) => ipcRenderer.invoke('playlists:rename', playlistId, name) as Promise<void>,
    remove: (playlistId) => ipcRenderer.invoke('playlists:remove', playlistId) as Promise<void>,
    addRecording: (playlistId, recordingId, parentGroupId) =>
      ipcRenderer.invoke('playlists:addRecording', playlistId, recordingId, parentGroupId) as Promise<void>,
    addGroup: (playlistId, parentGroupId, name) =>
      ipcRenderer.invoke('playlists:addGroup', playlistId, parentGroupId, name) as Promise<PlaylistItemNode>,
    renameItem: (itemId, name) => ipcRenderer.invoke('playlists:renameItem', itemId, name) as Promise<void>,
    removeItem: (itemId) => ipcRenderer.invoke('playlists:removeItem', itemId) as Promise<void>,
    moveItem: (itemId, direction) => ipcRenderer.invoke('playlists:moveItem', itemId, direction) as Promise<void>,
    moveItemToGroup: (itemId, newParentGroupId) =>
      ipcRenderer.invoke('playlists:moveItemToGroup', itemId, newParentGroupId) as Promise<void>,
    addLinkedFolder: (playlistId, parentGroupId, folderPath) =>
      ipcRenderer.invoke(
        'playlists:addLinkedFolder',
        playlistId,
        parentGroupId,
        folderPath
      ) as Promise<LinkedFolderScanResult>,
    rescanLinkedFolder: (itemId) =>
      ipcRenderer.invoke('playlists:rescanLinkedFolder', itemId) as Promise<LinkedFolderScanResult>,
    selectFolder: () => ipcRenderer.invoke('playlists:selectFolder') as Promise<string | null>
  },
  export: {
    estimate: () => ipcRenderer.invoke('export:estimate') as Promise<ExportPlaylistOption[]>,
    selectDestination: () => ipcRenderer.invoke('export:selectDestination') as Promise<string | null>,
    run: (request: ExportRequest) => ipcRenderer.invoke('export:run', request) as Promise<ExportResult>
  },
  projector: {
    toggle: (recordingId: number) => ipcRenderer.send('projector:toggle', recordingId),
    setBlank: (blank: boolean) => ipcRenderer.send('projector:setBlank', blank),
    pushSync: (payload: ProjectorSyncPayload) => ipcRenderer.send('projector:sync', payload),
    onSync: (cb: (payload: ProjectorSyncPayload) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: ProjectorSyncPayload): void => cb(payload)
      ipcRenderer.on('projector:sync', listener)
      return () => ipcRenderer.removeListener('projector:sync', listener)
    },
    onClosed: (cb: () => void) => {
      const listener = (): void => cb()
      ipcRenderer.on('projector:closed', listener)
      return () => ipcRenderer.removeListener('projector:closed', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
