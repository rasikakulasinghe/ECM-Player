// Types shared between the main process, preload bridge, and renderer.

export type RecordingKind = 'video' | 'image' | 'other'
export type StudyType = 'ECHO' | 'CATH' | 'IMG' | null

export interface Patient {
  id: string
  name: string
}

export interface Assessment {
  id: number
  patientId: string
  folderPath: string
  rawFolderName: string
  date: string | null
}

export interface Recording {
  id: number
  assessmentId: number | null
  filePath: string
  fileName: string
  kind: RecordingKind
  studyType: StudyType
  capturedAt: string | null
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  thumbPath: string | null
}

export interface OtherFile {
  fileName: string
  filePath: string
}

export interface PatientTreeNode extends Patient {
  assessments: (Assessment & {
    recordings: Recording[]
    otherFiles: OtherFile[]
  })[]
  bookmarked: boolean
}

export interface Mark {
  id: number
  kind: 'patient' | 'file'
  refId: string
  note: string
  createdAt: string
}

export interface VideoNote {
  id: number
  recordingId: number
  frame: number
  note: string
  createdAt: string
}

export interface PlayableResult {
  path: string
  transcoded: boolean
}

export interface ScanResult {
  patients: number
  assessments: number
  recordings: number
  skipped: string[]
}

export interface AppSettings {
  rootFolder: string | null
  lastRecordingId: number | null
  lastPositionSeconds: number | null
}

export interface PlaylistSummary {
  id: number
  name: string
  itemCount: number
  totalDuration: number
}

export type PlaylistItemKind = 'recording' | 'group' | 'linked_folder'

export interface PlaylistItemNode {
  id: number
  kind: PlaylistItemKind
  position: number
  // kind === 'recording'
  recording: Recording | null
  // kind === 'group' | 'linked_folder'
  name: string | null
  // kind === 'linked_folder'
  folderPath: string | null
  linkedAt: string | null
  missing: boolean
  // kind === 'group' | 'linked_folder'
  children: PlaylistItemNode[]
}

export interface PlaylistDetail extends PlaylistSummary {
  items: PlaylistItemNode[]
}

export interface LinkedFolderScanResult {
  added: number
  skipped: string[]
}

export interface ExportPlaylistOption {
  id: number
  name: string
  itemCount: number
  estimatedBytes: number
}

export interface ExportRequest {
  playlistIds: number[]
  hidePatientNames: boolean
  destinationFolder: string
}

export interface ExportResult {
  destinationPath: string
  fileCount: number
  totalBytes: number
}

// The API surface exposed on `window.api` by the preload script.
export interface PreloadApi {
  windowControls: {
    minimize: () => void
    maximize: () => void
    close: () => void
  }
  settings: {
    get: () => Promise<AppSettings>
    selectRootFolder: () => Promise<string | null>
    setResume: (recordingId: number | null, positionSeconds: number) => Promise<void>
  }
  library: {
    scan: () => Promise<ScanResult>
    getPatientTree: () => Promise<PatientTreeNode[]>
    setStudyType: (recordingId: number, studyType: StudyType) => Promise<void>
    getRecording: (recordingId: number) => Promise<Recording | null>
    saveCapture: (recordingId: number, frame: number, pngData: ArrayBuffer) => Promise<{ path: string }>
  }
  playback: {
    ensurePlayable: (recordingId: number) => Promise<PlayableResult>
  }
  marks: {
    list: () => Promise<Mark[]>
    add: (kind: 'patient' | 'file', refId: string, note: string) => Promise<Mark>
    update: (id: number, note: string) => Promise<void>
    remove: (id: number) => Promise<void>
  }
  videoNotes: {
    list: (recordingId: number) => Promise<VideoNote[]>
    add: (recordingId: number, frame: number, note: string) => Promise<VideoNote>
    update: (id: number, note: string) => Promise<void>
    remove: (id: number) => Promise<void>
  }
  playlists: {
    list: () => Promise<PlaylistSummary[]>
    getTree: (playlistId: number) => Promise<PlaylistDetail>
    create: (name: string) => Promise<PlaylistSummary>
    rename: (playlistId: number, name: string) => Promise<void>
    remove: (playlistId: number) => Promise<void>
    addRecording: (playlistId: number, recordingId: number, parentGroupId: number | null) => Promise<void>
    addGroup: (playlistId: number, parentGroupId: number | null, name: string) => Promise<PlaylistItemNode>
    renameItem: (itemId: number, name: string) => Promise<void>
    removeItem: (itemId: number) => Promise<void>
    moveItem: (itemId: number, direction: 'up' | 'down') => Promise<void>
    addLinkedFolder: (
      playlistId: number,
      parentGroupId: number | null,
      folderPath: string
    ) => Promise<LinkedFolderScanResult>
    rescanLinkedFolder: (itemId: number) => Promise<LinkedFolderScanResult>
    selectFolder: () => Promise<string | null>
  }
  export: {
    estimate: () => Promise<ExportPlaylistOption[]>
    selectDestination: () => Promise<string | null>
    run: (request: ExportRequest) => Promise<ExportResult>
  }
  projector: {
    open: (recordingId: number) => void
  }
}
