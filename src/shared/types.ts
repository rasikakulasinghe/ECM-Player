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

// Draw/Annotate overlay + projector mirror -------------------------------
//
// Shape points/bounds are always expressed in the recording's native media
// pixel space (0,0 at the top-left of the frame, matching
// video.videoWidth/videoHeight or img.naturalWidth/naturalHeight) -- never in
// on-screen CSS pixels. That keeps a shape's position meaningful regardless
// of the current zoom/pan, the window's size, or which window (main stage vs.
// projector) is rendering it: each renderer fits an SVG viewBox of exactly
// that size into its own box with the same "contain" semantics the <video>/
// <img> element itself uses, so they always line up.

export interface Point {
  x: number
  y: number
}

export type DrawTool = 'pen' | 'line' | 'arrow' | 'circle' | 'rect' | 'text' | 'laser' | 'eraser'

interface ShapeBase {
  id: string
  color: string
  /** Stroke width (or font size basis, for text), in native media pixels. */
  width: number
}

export type Shape =
  | (ShapeBase & { kind: 'pen'; points: Point[] })
  | (ShapeBase & { kind: 'line'; from: Point; to: Point })
  | (ShapeBase & { kind: 'arrow'; from: Point; to: Point })
  | (ShapeBase & { kind: 'circle'; from: Point; to: Point })
  | (ShapeBase & { kind: 'rect'; from: Point; to: Point })
  | (ShapeBase & { kind: 'text'; at: Point; text: string; fontSize: number; bg: string | null })
  | (ShapeBase & { kind: 'laser'; points: Point[]; createdAt: number })

/** Pushed from the main renderer (Stage) to the main process and forwarded to the projector window. */
export interface ProjectorSyncPayload {
  frame: number
  zoom: number
  pan: Point
  brightness: number
  contrast: number
  shapes: Shape[]
  /** The shape currently being drawn, if any -- so the projector mirrors mid-stroke too. */
  inProgress?: Shape | null
  /** Merged in by the main process from the latest `projector:setBlank` call before forwarding. */
  blank?: boolean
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
    saveAnnotatedFrame: (recordingId: number, frame: number, pngData: ArrayBuffer) => Promise<{ path: string }>
    saveCompareFrame: (recordingId: number, frame: number, pngData: ArrayBuffer) => Promise<{ path: string }>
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
    moveItemToGroup: (itemId: number, newParentGroupId: number) => Promise<void>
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
    /** Opens the projector window for this recording, or closes it if already open. */
    toggle: (recordingId: number) => void
    setBlank: (blank: boolean) => void
    pushSync: (payload: ProjectorSyncPayload) => void
    /** Returns an unsubscribe function. */
    onSync: (cb: (payload: ProjectorSyncPayload) => void) => () => void
    /** Fires when the projector window closes, however that happened (toggle, or the user closing it directly). Returns an unsubscribe function. */
    onClosed: (cb: () => void) => () => void
  }
}
