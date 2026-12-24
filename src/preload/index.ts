import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AddSourceFolderResult,
  DropToPlayResult,
  Annotation,
  AppSettings,
  AppSettingsUpdate,
  ConverterEncoderSupport,
  RemoveSourceFolderResult,
  ConverterJobOptions,
  ConverterJobState,
  ConverterQueueState,
  ConverterSourceItem,
  ConverterSourceScan,
  DicomDirResult,
  ExportPlaylistOption,
  ExportPreflight,
  ExportProgress,
  ExportRequest,
  ExportResult,
  FolderHit,
  FolderPreviewResult,
  HevcSupport,
  ImportConflicts,
  ImportProgress,
  ImportResolutions,
  ImportRunResult,
  ImportVerifyResult,
  LibraryAddResult,
  MissingCheckResult,
  MissingDeleteResult,
  MissingIds,
  LinkedFolderScanResult,
  Mark,
  PatientTreeNode,
  PlayableResult,
  PlaylistDetail,
  PlaylistItemNode,
  PlaylistSummary,
  PreloadApi,
  ProjectorHeader,
  ProjectorSettings,
  ProjectorSyncPayload,
  Recording,
  RelinkResult,
  SaveAnnotatedOptions,
  SaveResult,
  ScanResult,
  SourceDetails,
  StudyType,
  VideoNote
} from '@shared/types'

// Sent once, maybe before the page subscribes: remembered, so it isn't missed. (Not `createLatch`:
// importing that here would split the projector's sandboxed preload into two bundles.)
let thumbsRepaired = false
const thumbsListeners = new Set<() => void>()
ipcRenderer.on('library:thumbnailsRepaired', () => {
  thumbsRepaired = true
  // One throwing subscriber must not stop the rest (F47).
  for (const cb of thumbsListeners) {
    try {
      cb()
    } catch (err) {
      console.error(err)
    }
  }
})

const api: PreloadApi = {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  windowControls: {
    onCloseRequested: (cb: () => void) => {
      const listener = (): void => {
        // Tell main we're alive and handling it (otherwise it closes after a timeout).
        ipcRenderer.send('window:closeAck')
        cb()
      }
      ipcRenderer.on('window:closeRequested', listener)
      ipcRenderer.send('window:closeGuardReady')
      return () => ipcRenderer.removeListener('window:closeRequested', listener)
    },
    confirmClose: () => ipcRenderer.send('window:confirmClose'),
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximizedChange: (cb: (maximized: boolean) => void) => {
      const listener = (_event: unknown, maximized: boolean): void => cb(maximized)
      ipcRenderer.on('window:maximizedChanged', listener)
      return () => ipcRenderer.removeListener('window:maximizedChanged', listener)
    }
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get') as Promise<AppSettings>,
    update: (partial: AppSettingsUpdate) => ipcRenderer.invoke('settings:update', partial) as Promise<AppSettings>,
    addSourceFolder: () => ipcRenderer.invoke('settings:addSourceFolder') as Promise<AddSourceFolderResult>,
    removeSourceFolder: (path: string) => ipcRenderer.invoke('settings:removeSourceFolder', path) as Promise<RemoveSourceFolderResult>,
    restoreSourceFolder: (path: string, index: number) => ipcRenderer.invoke('settings:restoreSourceFolder', path, index) as Promise<string[]>,
    setResume: (recordingId, positionSeconds) =>
      ipcRenderer.invoke('settings:setResume', recordingId, positionSeconds) as Promise<void>,
    pickFolder: (title: string) => ipcRenderer.invoke('settings:pickFolder', title) as Promise<string | null>
  },
  library: {
    onThumbnailsRepaired: (cb: () => void) => {
      thumbsListeners.add(cb)
      if (thumbsRepaired) cb()
      return () => {
        thumbsListeners.delete(cb)
      }
    },
    onSaveFailing: (cb: (failing: boolean) => void) => {
      const listener = (_event: unknown, failing: boolean): void => cb(failing)
      ipcRenderer.on('library:saveFailing', listener)
      // It may have started before this page was loaded (e.g. the first save at startup).
      void (ipcRenderer.invoke('library:isSaveFailing') as Promise<boolean>).then(
        (failing) => {
          if (failing) cb(true)
        },
        () => undefined
      )
      return () => ipcRenderer.removeListener('library:saveFailing', listener)
    },
    scan: (sourcePath?: string) => ipcRenderer.invoke('library:scan', sourcePath) as Promise<ScanResult>,
    getPatientTree: () => ipcRenderer.invoke('library:getPatientTree') as Promise<PatientTreeNode[]>,
    getPatientNames: () => ipcRenderer.invoke('library:getPatientNames') as Promise<{ id: string; name: string }[]>,
    checkMissing: (openIds: number[]) => ipcRenderer.invoke('library:checkMissing', openIds) as Promise<MissingCheckResult>,
    deleteMissing: (ids: MissingIds, openIds: number[]) => ipcRenderer.invoke('library:deleteMissing', ids, openIds) as Promise<MissingDeleteResult>,
    setOpenRecordings: (openIds: number[]) => ipcRenderer.invoke('library:setOpenRecordings', openIds) as Promise<boolean>,
    shownRecordingIds: (ids: number[]) => ipcRenderer.invoke('library:shownRecordingIds', ids) as Promise<number[]>,
    keepMissing: (ids: MissingIds) => ipcRenderer.invoke('library:keepMissing', ids) as Promise<void>,
    setStudyType: (recordingId: number, studyType: StudyType) =>
      ipcRenderer.invoke('library:setStudyType', recordingId, studyType) as Promise<void>,
    getRecording: (recordingId: number) => ipcRenderer.invoke('library:getRecording', recordingId) as Promise<Recording | null>,
    deleteCapture: (recordingId: number) => ipcRenderer.invoke('library:deleteCapture', recordingId) as Promise<void>,
    importFiles: (options?: { borrow?: boolean }) => ipcRenderer.invoke('library:importFiles', options) as Promise<LibraryAddResult>,
    addPaths: (paths: string[], options?: { borrow?: boolean }) => ipcRenderer.invoke('library:addPaths', paths, options) as Promise<LibraryAddResult>,
    dropToPlay: (paths: string[]) => ipcRenderer.invoke('library:dropToPlay', paths) as Promise<DropToPlayResult>,
    releaseBorrowed: (recordingIds: number[]) =>
      ipcRenderer.invoke('library:releaseBorrowed', recordingIds) as Promise<{ removed: number[]; kept: { recordingId: number; fileName: string }[] }>,
    keepBorrowed: (requests: { recordingId: number; patientId?: string | null }[]) =>
      ipcRenderer.invoke('library:keepBorrowed', requests) as Promise<{ moved: number[]; stayed: number[] }>,
    searchFolders: (query: string) => ipcRenderer.invoke('library:searchFolders', query) as Promise<FolderHit[]>,
    defaultSearchFolders: () => ipcRenderer.invoke('library:defaultSearchFolders') as Promise<string[]>,
    saveCapture: (recordingId: number, frame: number, pngData: ArrayBuffer) =>
      ipcRenderer.invoke('library:saveCapture', recordingId, frame, pngData) as Promise<SaveResult>,
    saveAnnotatedFrame: (
      recordingId: number,
      frame: number,
      pngData: ArrayBuffer,
      shapesJson: string,
      baseData: ArrayBuffer | null,
      compositedFromBase: boolean,
      options: SaveAnnotatedOptions
    ) =>
      ipcRenderer.invoke(
        'library:saveAnnotatedFrame',
        recordingId,
        frame,
        pngData,
        shapesJson,
        baseData,
        compositedFromBase,
        options
      ) as Promise<SaveResult>,
    saveCompareFrame: (recordingId: number, frame: number, pngData: ArrayBuffer) =>
      ipcRenderer.invoke('library:saveCompareFrame', recordingId, frame, pngData) as Promise<SaveResult>
  },
  playback: {
    ensurePlayable: (recordingId: number, hevc?: HevcSupport) =>
      ipcRenderer.invoke('playback:ensurePlayable', recordingId, hevc) as Promise<PlayableResult>,
    preview: (recordingId: number, token: string, hevc?: HevcSupport) =>
      ipcRenderer.invoke('playback:preview', recordingId, token, hevc) as Promise<PlayableResult>,
    cancelPreview: (token: string) => ipcRenderer.send('playback:cancelPreview', token)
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
    remove: (id) => ipcRenderer.invoke('videoNotes:remove', id) as Promise<void>,
    listAll: () => ipcRenderer.invoke('videoNotes:listAll') as Promise<VideoNote[]>,
    setFrame: (id, frame) => ipcRenderer.invoke('videoNotes:setFrame', id, frame) as Promise<void>
  },
  annotations: {
    get: (recordingId) => ipcRenderer.invoke('annotations:get', recordingId) as Promise<Annotation | null>
  },
  playlists: {
    list: () => ipcRenderer.invoke('playlists:list') as Promise<PlaylistSummary[]>,
    getTree: (playlistId, options) => ipcRenderer.invoke('playlists:getTree', playlistId, options) as Promise<PlaylistDetail>,
    create: (name) => ipcRenderer.invoke('playlists:create', name) as Promise<PlaylistSummary>,
    rename: (playlistId, name) => ipcRenderer.invoke('playlists:rename', playlistId, name) as Promise<void>,
    remove: (playlistId) => ipcRenderer.invoke('playlists:remove', playlistId) as Promise<void>,
    addRecording: (playlistId, recordingId, parentGroupId) =>
      ipcRenderer.invoke('playlists:addRecording', playlistId, recordingId, parentGroupId) as Promise<void>,
    insertRecordingAfter: (playlistId, afterRecordingId, recordingId) =>
      ipcRenderer.invoke('playlists:insertRecordingAfter', playlistId, afterRecordingId, recordingId) as Promise<void>,
    addGroup: (playlistId, parentGroupId, name) =>
      ipcRenderer.invoke('playlists:addGroup', playlistId, parentGroupId, name) as Promise<PlaylistItemNode>,
    renameItem: (itemId, name) => ipcRenderer.invoke('playlists:renameItem', itemId, name) as Promise<void>,
    removeItem: (itemId) => ipcRenderer.invoke('playlists:removeItem', itemId) as Promise<void>,
    restoreItems: (playlistId, parentGroupId, items) =>
      ipcRenderer.invoke('playlists:restoreItems', playlistId, parentGroupId, items) as Promise<string[]>,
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
    previewFolder: (folderPath) => ipcRenderer.invoke('playlists:previewFolder', folderPath) as Promise<FolderPreviewResult>,
    clearNewBadges: (playlistId) => ipcRenderer.invoke('playlists:clearNewBadges', playlistId) as Promise<void>,
    selectFolder: () => ipcRenderer.invoke('playlists:selectFolder') as Promise<string | null>,
    relinkFolder: (itemId, newFolderPath) =>
      ipcRenderer.invoke('playlists:relinkFolder', itemId, newFolderPath) as Promise<LinkedFolderScanResult>,
    findRelinkCandidates: (deadPath) =>
      ipcRenderer.invoke('playlists:findRelinkCandidates', deadPath) as Promise<RelinkResult>
  },
  export: {
    estimate: () => ipcRenderer.invoke('export:estimate') as Promise<ExportPlaylistOption[]>,
    selectDestination: () => ipcRenderer.invoke('export:selectDestination') as Promise<string | null>,
    run: (request: ExportRequest) => ipcRenderer.invoke('export:run', request) as Promise<ExportResult>,
    preflight: (destinationFolder: string | null, playlistIds: number[], excludedItemIds?: number[]) =>
      ipcRenderer.invoke('export:preflight', destinationFolder, playlistIds, excludedItemIds) as Promise<ExportPreflight>,
    onProgress: (cb: (progress: ExportProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: ExportProgress): void => cb(progress)
      ipcRenderer.on('export:progress', listener)
      return () => ipcRenderer.removeListener('export:progress', listener)
    }
  },
  import: {
    selectPackageFolder: () => ipcRenderer.invoke('import:selectPackageFolder') as Promise<string | null>,
    verify: (folderPath: string) => ipcRenderer.invoke('import:verify', folderPath) as Promise<ImportVerifyResult>,
    resolveConflicts: (folderPath: string) =>
      ipcRenderer.invoke('import:resolveConflicts', folderPath) as Promise<ImportConflicts>,
    run: (folderPath: string, resolutions: ImportResolutions) =>
      ipcRenderer.invoke('import:run', folderPath, resolutions) as Promise<ImportRunResult>,
    defaultCopyTo: () => ipcRenderer.invoke('import:defaultCopyTo') as Promise<string>,
    selectCopyTo: () => ipcRenderer.invoke('import:selectCopyTo') as Promise<string | null>,
    relink: (packageId: string, newFolderPath: string) =>
      ipcRenderer.invoke('import:relink', packageId, newFolderPath) as Promise<void>,
    onProgress: (cb: (progress: ImportProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: ImportProgress): void => cb(progress)
      ipcRenderer.on('import:progress', listener)
      return () => ipcRenderer.removeListener('import:progress', listener)
    }
  },
  converter: {
    listEncoders: () => ipcRenderer.invoke('converter:listEncoders') as Promise<ConverterEncoderSupport>,
    readDicomDir: (rootPath: string) => ipcRenderer.invoke('converter:readDicomDir', rootPath) as Promise<DicomDirResult>,
    selectSources: (mode: 'files' | 'folder') => ipcRenderer.invoke('converter:selectSources', mode) as Promise<ConverterSourceScan | null>,
    selectDestination: () => ipcRenderer.invoke('converter:selectDestination') as Promise<string | null>,
    enqueue: (sources: ConverterSourceItem[], destinationFolder: string, options: ConverterJobOptions) =>
      ipcRenderer.invoke('converter:enqueue', sources, destinationFolder, options) as Promise<ConverterJobState[]>,
    cancelJob: (jobId: string) => ipcRenderer.invoke('converter:cancelJob', jobId) as Promise<void>,
    pauseJob: (jobId: string) => ipcRenderer.invoke('converter:pauseJob', jobId) as Promise<void>,
    sourceDetails: (filePath: string, kind: 'video' | 'image') =>
      ipcRenderer.invoke('converter:sourceDetails', filePath, kind) as Promise<SourceDetails>,
    resumeJob: (jobId: string) => ipcRenderer.invoke('converter:resumeJob', jobId) as Promise<void>,
    removeJob: (jobId: string) => ipcRenderer.invoke('converter:removeJob', jobId) as Promise<void>,
    pauseAll: () => ipcRenderer.invoke('converter:pauseAll') as Promise<void>,
    cancelAll: () => ipcRenderer.invoke('converter:cancelAll') as Promise<void>,
    clearFinished: () => ipcRenderer.invoke('converter:clearFinished') as Promise<void>,
    openOutput: (path: string) => ipcRenderer.invoke('converter:openOutput', path) as Promise<void>,
    showOutputInFolder: (path: string) => ipcRenderer.invoke('converter:showOutputInFolder', path) as Promise<void>,
    copyDiscToTemp: (rootPath: string, keepRoots: string[]) =>
      ipcRenderer.invoke('converter:copyDiscToTemp', rootPath, keepRoots) as Promise<string | null>,
    cancelDiscCopy: (copy?: string) => ipcRenderer.invoke('converter:cancelDiscCopy', copy) as Promise<void>,
    onDiscCopyProgress: (cb: (percent: number) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, percent: number): void => cb(percent)
      ipcRenderer.on('converter:discCopyProgress', listener)
      return () => ipcRenderer.removeListener('converter:discCopyProgress', listener)
    },
    getQueueState: () => ipcRenderer.invoke('converter:getQueueState') as Promise<ConverterQueueState | null>,
    getJobs: () => ipcRenderer.invoke('converter:getJobs') as Promise<ConverterJobState[]>,
    clearQueueState: () => ipcRenderer.invoke('converter:clearQueueState') as Promise<void>,
    onProgress: (cb: (jobs: ConverterJobState[]) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, jobs: ConverterJobState[]): void => cb(jobs)
      ipcRenderer.on('converter:progress', listener)
      return () => ipcRenderer.removeListener('converter:progress', listener)
    }
  },
  projector: {
    open: (recordingId: number) => ipcRenderer.invoke('projector:open', recordingId) as Promise<boolean>,
    close: () => ipcRenderer.send('projector:close'),
    isOpen: () => ipcRenderer.invoke('projector:isOpen') as Promise<boolean>,
    setBlank: (blank: boolean) => ipcRenderer.send('projector:setBlank', blank),
    pushSync: (payload: ProjectorSyncPayload) => ipcRenderer.send('projector:sync', payload),
    headerFor: (recordingId: number, hideNames: boolean) =>
      ipcRenderer.invoke('projector:headerFor', recordingId, hideNames) as Promise<ProjectorHeader | null>,
    settings: () => ipcRenderer.invoke('projector:settings') as Promise<ProjectorSettings>,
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
