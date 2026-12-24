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
  /** The source folder a scan found this visit in; null for an imported or added-from-disk visit (always shown). */
  sourceFolder: string | null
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
  /**
   * Null for a scanned or imported recording; 'capture' for a frame saved by the stage's capture,
   * annotate or compare tools; 'converted' for a copy made by the Converter (green CONVERTED badge).
   */
  source: 'capture' | 'converted' | null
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

/**
 * Saved drawing shapes for one annotated picture (AD-10). `basePath` is a
 * hidden, shapes-free copy of the picture's pixels (set once, never changed)
 * that re-edits composite onto, so erased shapes genuinely disappear.
 */
export interface Annotation {
  recordingId: number
  basePath: string
  shapesJson: string
  createdAt: string
  updatedAt: string
  /** The brightness/contrast baked into the annotated picture, restored on re-edit (D9); null when not recorded. */
  view?: AnnotationView | null
}

/** Brightness and contrast, in percent (100 = unchanged). */
export interface AnnotationView {
  brightness: number
  contrast: number
}

/** Which HEVC profiles this machine's renderer can decode. */
export interface HevcSupport {
  main: boolean
  main10: boolean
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
  /** Source folders that could not be read (an unplugged drive, say); also named in `skipped`. */
  unreadableSources: string[]
}

/** Recordings, and bookmarked patients, named in the missing-files question or its answer. */
export interface MissingIds {
  recordingIds: number[]
  patientIds: string[]
}

/** What went missing from the source folders although it holds saved work, so the user is asked. */
export interface MissingAsk {
  recordings: { id: number; fileName: string }[]
  /** Bookmarked patients whose visit folders are all gone. */
  patients: { id: string; name: string }[]
}

export interface MissingCheckResult {
  /** The patient list is different now. */
  changed: boolean
  ask: MissingAsk
}

export interface MissingDeleteResult {
  deleted: number
  /** Asked for but left alone: back on disk, not readable just now, or open in the player. */
  skipped: number
}

/** Sources › Add folder…: the list afterwards, the folder added (null when cancelled or refused), and why it was refused. */
export interface AddSourceFolderResult {
  sourceFolders: string[]
  added: string | null
  refused: string | null
}

/** Sources › ×: the list afterwards, and the place the folder had (-1 when it was not listed), for Undo. */
export interface RemoveSourceFolderResult {
  sourceFolders: string[]
  index: number
}

export type TextSize = 'small' | 'medium' | 'large'
export type FileListPosition = 'left' | 'right'
export type AfterVideoEndsMode = 'stop' | 'loop' | 'next' | 'random'

export interface ImportedPackageStatus {
  id: string
  name: string
  folderPath: string
  importedAt: string
  missing: boolean
  /** The local playlist each of its playlists went into, in package order; absent on imports by older versions (N15). */
  playlistIds?: (number | null)[]
}

export interface AppSettings {
  /** The folders whose patients are listed, in order (guide §1). Changed only through Sources › Add folder… / ×. */
  sourceFolders: string[]
  lastRecordingId: number | null
  lastPositionSeconds: number | null

  // General
  textSize: TextSize
  fileListPosition: FileListPosition
  hidePatientNames: boolean
  /** Guide §5: save frame captures in the visit's `images` folder instead of next to the video. */
  saveCapturesToImagesFolder: boolean
  firstRunTips: boolean

  // Playback
  playAllPictureDurationSeconds: number
  afterVideoEndsMode: AfterVideoEndsMode
  /** How long a picture reached by auto-advance stays; 0 = pictures are skipped. */
  autoAdvancePictureSeconds: number
  playbackSpeed: number
  wheelStepFramesEnabled: boolean
  rememberPosition: boolean

  // Import & export
  recentExportFolders: string[]
  recentImportFolders: string[]
  importedPackages: ImportedPackageStatus[]
  rememberLastExportFolder: boolean

  // Compare (guide §7 "Choose folders…"): folders the chooser's search box also looks in.
  compareSearchFolders: string[]
}

/** Guide §7: a media file found in one of the user's chosen folders (not in the library yet). */
export interface FolderHit {
  path: string
  fileName: string
  /** Path relative to the chosen folder it was found in (what the search matched). */
  relPath: string
  /** The chosen folder it was found in. */
  root: string
  kind: 'video' | 'image'
}

/** `truncated`: the chosen folders hold more than the search looks through, so files may be missing from `hits`. */
export interface FolderSearchResult {
  hits: FolderHit[]
  truncated: boolean
}

/** Guide §7: a file the compare chooser added to the library as borrowed (asked about when compare closes). */
export interface BorrowedRecording {
  recordingId: number
  /** True when its folder visit was new (it may then be filed under another patient); false when the visit pre-existed. */
  visitCreated: boolean
}

/** What the compare chooser's add calls return; `borrowed` is filled only with `{ borrow: true }`. */
export interface LibraryAddResult {
  recordings: Recording[]
  skipped: string[]
  borrowed?: BorrowedRecording[]
}

/**
 * Guide §12 / §15 drop on the main window: an export set opens Import (`others`: other dropped items
 * left alone); anything else plays, in drop order, and folders of patient folders join Sources.
 */
export type DropToPlayResult =
  | { import: string; others: number }
  | {
      /** Playable recordings, in drop order (already in the library, or just added to it). */
      recordings: Recording[]
      /** One line per item that adds nothing to play (unreadable, not a video or picture, empty folder). */
      skipped: string[]
      /** The Play-all bar's name: a dropped folder's name, or "Dropped files". */
      label: string
      /** Folders added to Sources (the renderer then scans each, as after Sources › Add folder…). */
      sourcesAdded: string[]
      /** "<folder>: <why>" for folders of patient folders that could not be added (or scanned). */
      sourceRefusals: string[]
    }

/** `importedPackages` is written only by the main process (Import, relink): a renderer update could race it (E-68). */
export type AppSettingsUpdate = Partial<
  Omit<AppSettings, 'sourceFolders' | 'lastRecordingId' | 'lastPositionSeconds' | 'importedPackages'>
>

// Converter -----------------------------------------------------------------

/** 'same' (guide §17 "Same as input"): videos and DICOM → MP4 (H.264), pictures → PNG. 'lossless-mkv' is for DICOM only. */
export type ConverterFormat = 'same' | 'h264' | 'h265' | 'lossless-mkv' | 'png-sequence' | 'png-still'

/** Guide §17 quality presets (a UI choice that sets quality/scale; 'lossless' also picks the lossless MKV format). */
export type ConverterPreset = 'visually-lossless' | 'balanced' | 'small' | 'lossless' | 'custom'

/** Converter destination meaning "each copy goes into its patient's own folder" (guide §17 default). */
export const PATIENT_FOLDER_DESTINATION = '@patient-folder'

export interface ConverterEncoderSupport {
  h265: boolean
  ffv1: boolean
}

/** What DICOM files say about their series and patient; '' where they say nothing. */
export interface DicomIdentity {
  /** Series Instance UID: the files' own, unlike the keys below. */
  seriesUid: string
  patientId: string
  patientName: string
}

export interface ConverterSourceItem {
  /** A stable key for this source item within the batch (file path, or `${seriesUid}` for a DICOM series). */
  key: string
  label: string
  /** A DICOM series' label with its patient hidden, shown instead while Hide patient names is on. */
  maskedLabel?: string
  /** null for a DICOM series that hasn't been materialized into a file yet. */
  filePath: string | null
  kind: 'video' | 'image' | 'dicom-series'
  isDicom: boolean
  /** A DICOM series' root folder/disc: lets it be read again after a restart, when the in-memory series map is gone (E-14). */
  dicomRoot?: string
  /** Set when `dicomRoot` is a "copy the disc to this PC first" copy: the original disc, read when the copy is gone (CR-13). */
  dicomFallbackRoot?: string
  /** A series found without a DICOMDIR: its instance files in order, so a restarted batch needs no rescan. */
  dicomFiles?: string[]
  /** How many files the series had when it was added: fewer later means some are missing (N34). Absent in batches saved before this. */
  dicomFileCount?: number
  /** Whose series it was when it was added: the files read later must agree (N35). Absent in batches saved before this. */
  dicomIdentity?: DicomIdentity
  /** Set when this is one clip of a series whose clips have different speeds (N33): which of the series' files, in order. */
  dicomClip?: { seriesKey: string; start: number; count: number }
  /** The visit of a picked file that is already in the library -- lets the converted output be re-linked to the same patient. Null otherwise, and for DICOM. */
  assessmentId: number | null
}

/** Guide §17 one-file view: what the Converter knows about a single source (unknowns null). */
export interface SourceDetails {
  width: number | null
  height: number | null
  fps: number | null
  duration: number | null
  frameCount: number | null
  sizeBytes: number | null
  kind: 'video' | 'image'
}

export interface ConverterJobOptions {
  format: ConverterFormat
  /** Remembered so a resumed batch shows the same preset. */
  preset?: ConverterPreset
  quality: number // CRF-ish, 0-51 (lower = better) for h264/h265; ignored for png/lossless-mkv
  scalePercent: number // 25-200, 100 = source size
  stripAudio: boolean
  deIdentify: boolean
}

/** 'paused': held by the user (a running job is stopped and restarts from the beginning on resume). */
export type ConverterJobStatus = 'queued' | 'running' | 'paused' | 'done' | 'error' | 'skipped' | 'canceled'

export interface ConverterJobState {
  id: string
  sourceLabel: string
  /** The source's `maskedLabel`, so the row stays hidden after the source list is gone. */
  sourceMaskedLabel?: string
  sourceKey: string
  status: ConverterJobStatus
  progressPct: number
  outputPath: string | null
  message: string | null
  /** Set once the output has been inserted into the library (only when the source had an assessmentId and the format produces a single playable file). */
  outputRecordingId: number | null
  /** The destination and options this job was queued with: a later batch must not change them (A-9/E-12). */
  destination?: string
  options?: ConverterJobOptions
}

/** Sources to convert with the same options, into the same place. */
export interface ConverterBatch {
  sources: ConverterSourceItem[]
  /** A folder, or `PATIENT_FOLDER_DESTINATION`. */
  destinationFolder: string
  options: ConverterJobOptions
}

export interface ConverterQueueState {
  destinationFolder: string
  options: ConverterJobOptions
  jobs: ConverterJobState[]
  sources: ConverterSourceItem[]
}

export interface DicomSeriesSummary {
  seriesUid: string
  seriesDescription: string
  patientName: string
  patientId: string
  studyDate: string | null
  instanceCount: number
  /** The folder holding the DICOMDIR (disc series only). */
  rootPath?: string
  identity?: DicomIdentity
  /** The instance files, in order (loose series only). */
  dicomFiles?: string[]
}

export interface DicomDirResult {
  series: DicomSeriesSummary[]
  errors: string[]
}

/** What "Add source…" found in the picked files or folder. */
export interface ConverterSourceScan {
  /** Videos and pictures, ready to add. */
  media: ConverterSourceItem[]
  /** DICOM series, added only when ticked. */
  series: DicomSeriesSummary[]
  /** The folder holding the DICOMDIR, when one gave series. */
  discRoot: string | null
  dicomErrors: string[]
  /** Files that couldn't be used (unreadable or non-image DICOM, or an unsupported picked file). */
  skipped: number
  /** True when the folder walk stopped early. */
  truncated: boolean
}

// Import / Export -------------------------------------------------------

export interface PlaylistSummary {
  id: number
  name: string
  itemCount: number
  totalDuration: number
  /** ISO timestamp -- backs the Lists panel's "Newest first" sort. */
  createdAt: string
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
  /** Set when this row was inserted by a *rescan* of an already-linked folder (never on the initial link) — backs the "NEW" badge until the playlist is next selected. */
  addedAt: string | null
}

export interface PlaylistDetail extends PlaylistSummary {
  items: PlaylistItemNode[]
}

export interface LinkedFolderScanResult {
  added: number
  skipped: string[]
}

/** Read-only recursive scan of a candidate folder, for the "New playlist from folder…" preview dialog. */
export interface FolderPreviewResult {
  mediaCount: number
  alreadyInLibraryCount: number
  /** Guide §11: "how many videos, pictures and patients it found". */
  videoCount: number
  pictureCount: number
  /** Distinct patients, from patient-named folders (ID + name + date) inside the folder. */
  patientCount: number
  /** True when the folder was too big or too deep to count in full (the counts are then a lower bound). */
  truncated?: boolean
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
  /** Guide §14 "Folder name" (validated with folderNameProblem); "(2)" is added if it's taken. Defaults to a suggestion. */
  folderName?: string
  /** The user confirmed the drive is kept safe (required for 3+ named patients; checked in main too). */
  confirmedSafe?: boolean
  /** Guide §14 "2 · Contents": playlist item ids left out (an unticked group/folder leaves out everything inside it). */
  excludedItemIds?: number[]
  /** Guide §14 "3 · Your data" (both default on). */
  includeNotes?: boolean
  includeBookmarks?: boolean
  /** Pictures saved with drawings stay re-editable after import (default on). */
  includeAnnotations?: boolean
}

/** Checked before Export (guide §14): free space at the destination and how many patients the chosen playlists include. */
export interface ExportPreflight {
  /** Bytes of the drawings' original pictures, copied too when drawings are included (N53). */
  drawingBytes: number
  /** Null when it couldn't be measured. */
  freeBytes: number | null
  patientCount: number
  /** Bytes the export will copy (each file on disk once per playlist, as it copies them; no headroom). Null when it couldn't be measured. */
  neededBytes: number | null
  /** Ticked files not found on this computer: the export leaves them out. */
  missingIds: number[]
}

export interface ExportResult {
  destinationPath: string
  fileCount: number
  totalBytes: number
  /** Ticked files left out because they're missing on this computer, named as in summary.txt (masked with names hidden). */
  missingFiles: string[]
  /** Names hidden: ticked files left out because names stored inside them could not be removed, named the same way. */
  uncleanedFiles: string[]
}

/** Pushed from the main process during `export:run` via `export:progress`. */
export interface ExportProgress {
  phase: 'copying' | 'writing-manifest' | 'done'
  current: number
  total: number
  label: string
}

// Import ------------------------------------------------------------------

export interface ImportMediaCheck {
  relativePath: string
  /** 'unverified': present, but the package holds no checksum for it (made by an older version); it is imported. */
  status: 'ok' | 'mismatch' | 'missing' | 'unverified'
}

export interface ImportVerifyResult {
  /** Every file was checked against its checksum and matches. */
  ok: boolean
  packageName: string
  patients: { id: string; name: string }[]
  playlistNames: string[]
  files: ImportMediaCheck[]
  /** Files left out of the import: damaged or missing. */
  badFileCount: number
  unverifiedCount: number
}

/**
 * Pushed from the main process via `import:progress` while a package is checked (`import:verify`,
 * phase 'verifying') and while it is imported (`import:run`, 'importing'), then once with 'done'.
 * `current` of `total` files; `label` names the file at hand.
 */
export interface ImportProgress {
  /** The number the dialog gave this check or import (N66). */
  run?: number
  phase: 'verifying' | 'importing' | 'done'
  current: number
  total: number
  label: string
}

export interface PatientConflict {
  importedId: string
  importedName: string
  localName: string
}

/** A patient whose question an earlier import of this package answered: told, not asked again (ND8). */
export interface SettledPatient {
  importedId: string
  localId: string
  localName: string
}

export interface PlaylistConflict {
  /** The playlist's place in the package: the key of its answer, since two may share a name (N15). */
  index: number
  importedName: string
  /** The local playlist Merge adds to. */
  localName: string
  /** 1 for the first playlist of this name in the package, 2 for the next… */
  occurrence: number
}

export interface ImportConflicts {
  patientConflicts: PatientConflict[]
  settledPatients: SettledPatient[]
  playlistConflicts: PlaylistConflict[]
  /** When this package (by exportId) was last imported, or null if never; a re-import adds only what is missing. */
  alreadyImportedAt: string | null
}

export type PatientConflictResolution = 'merge' | 'keep-separate'
export type PlaylistConflictResolution = 'merge' | 'keep-separate'

export interface ImportResolutions {
  patients: Record<string, PatientConflictResolution>
  /** Keyed by `PlaylistConflict.index`. */
  playlists: Record<string, PlaylistConflictResolution>
  /** Guide §15 "Copy files to": the folder to keep the imported videos in (default: `<first source folder>/_Imported`). */
  copyTo?: string | null
}

/**
 * A file of the package that was not imported (guide §15). 'unsupported': not a kind of file the app keeps.
 * 'drawings': the picture was imported, but its editable drawings were damaged or missing.
 */
export interface ImportLeftOutFile {
  relativePath: string
  why: 'damaged' | 'unreadable' | 'missing' | 'unsupported' | 'drawings'
}

export interface ImportRunResult {
  filesLeftOut: ImportLeftOutFile[]
  /** Pictures that came with re-editable drawings (v3 packages). */
  annotations: number
  /** The playlists created or merged into, in export order (guide §15 "Open playlist"). */
  playlistIds: number[]
  patients: number
  playlists: number
  recordings: number
  notes: number
  bookmarks: number
  /** Notes and bookmarks whose recording is unknown (an old package) or was not imported. */
  notesLeftOut: number
  bookmarksLeftOut: number
}

export interface RelinkCandidate {
  path: string
}

export interface RelinkResult {
  candidates: RelinkCandidate[]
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

/** Bookkeeping that didn't happen after a capture/annotation file was written (the save itself succeeded). */
export type SaveWarning = 'not-in-library' | 'not-re-editable' | 'shapes-not-recorded' | 'saved-elsewhere'

/** Result of a capture/annotation save: the written file, plus any bookkeeping that failed. */
export interface SaveResult {
  path: string
  warnings?: SaveWarning[]
  /** The library row created for the saved picture, when it was added to the library. */
  recordingId?: number
  /** The saved annotation's new `updatedAt` (its version token for the next in-place save), when one was recorded. */
  annotationUpdatedAt?: string
}

/** Options for `library.saveAnnotatedFrame`. */
export interface SaveAnnotatedOptions {
  /** `updatedAt` of the annotation the renderer composited from (null when it had none loaded). */
  expectedUpdatedAt: string | null
  /** Save as a separate `_annotated` copy on the annotation's pristine base instead of overwriting in place. */
  asNewCopy?: boolean
  /** The brightness/contrast baked into this save, kept with its drawings (D9). */
  view?: AnnotationView | null
}

/** Error-message prefix of an in-place save refused because the annotation was saved elsewhere meanwhile. */
export const ANNOTATION_STALE_PREFIX = 'ANNOTATION_STALE:'

/** Pushed from the main renderer (Stage) to the main process and forwarded to the projector window. */
export interface ProjectorSyncPayload {
  frame: number
  zoom: number
  /** Zoom pan in the recording's native media px (not the Stage's CSS px), so a differently sized projector pane shows the same region. */
  pan: Point
  brightness: number
  contrast: number
  /** Drawn over the projected image: every shape when `baseImagePath` is set, otherwise only shapes not yet burned into the file. */
  shapes: Shape[]
  /** The shape currently being drawn, if any -- so the projector mirrors mid-stroke too. */
  inProgress?: Shape | null
  /**
   * Set while the Stage shows an annotated picture's pristine base (draw mode, or a changed brightness):
   * the projector shows this image with `shapes` (all of them) instead of the
   * burned-in file, so erased/moved saved drawings match the presenter's screen.
   */
  baseImagePath?: string | null
  /** The file itself already has the brightness/contrast in it: they apply over the base only (N84). */
  viewInFile?: boolean
  /** The Stage is playing (the projector plays along instead of only seeking). */
  playing?: boolean
  /** The Stage's position in seconds (works without a known frame rate). */
  time?: number
  /** Settings › Playback speed: both sides play at it. */
  speed: number
  /** With `baseImagePath`: ids of the shapes already burned into the annotated file, so a fallback to that file does not draw them twice. */
  burnedShapeIds?: string[]
  /** Mirrors Settings › Hide patient names, so the projector follows it live. */
  hidePatientNames?: boolean
  /** Library-wide counter bumped after any in-place overwrite (so the projector re-reads the image; occasionally needlessly). */
  imageVersion?: number
  /** Counts the Stage's Try again clicks: a file that failed here is loaded again too. */
  mediaTries?: number
  /** Merged in by the main process from the latest `projector:setBlank` call before forwarding. */
  blank?: boolean
  /** The recording on the main (left) side; the projector window follows it, whichever file is opened. */
  recordingId?: number
  /** No recording is selected: the projector shows black. */
  idle?: boolean
  /** Compare is open: the projector shows the right side too, at this time, with its own drawings (guide §7). */
  compare?: {
    recordingId: number
    time: number
    /** The right side's video is running: the projector plays it too instead of seeking along. */
    playing?: boolean
    shapes: Shape[]
    /** Set while that side shows an annotated picture's pristine base. */
    baseImagePath?: string | null
    /** As for the main side. */
    viewInFile?: boolean
    /** With `baseImagePath`: shapes already in the annotated file, left out if that file has to stand in. */
    burnedShapeIds?: string[]
    /** That side's magnifier and sun; `pan` in native media px, like the main side's. */
    view?: { zoom: number; pan: Point; brightness: number; contrast: number }
  } | null
}

/** The projector's header for one recording, already masked when names are hidden (CR-6). */
export interface ProjectorHeader {
  /** Null for a file that belongs to no patient (a linked folder). */
  patientLabel: string | null
  fileName: string
}

/**
 * The reduced `window.api` of the projector window (`src/preload/projector.ts`). An audience sees that
 * window, so add only what it needs.
 */
export interface ProjectorApi {
  library: Pick<PreloadApi['library'], 'getRecording'>
  playback: Pick<PreloadApi['playback'], 'preview' | 'cancelPreview'>
  projector: Pick<PreloadApi['projector'], 'onSync' | 'headerFor' | 'settings'>
}

export interface ProjectorSettings {
  hidePatientNames: boolean
}

// The API surface exposed on `window.api` by the preload script.
export interface PreloadApi {
  /** The disk path of a `File` from a drop (Electron's `webUtils.getPathForFile`; `File.path` is gone). Empty when it has none. */
  getPathForFile: (file: File) => string
  windowControls: {
    /**
     * The user asked to close the main window. Subscribing tells main the
     * renderer will answer (before that, closes go straight through); each
     * request is acked automatically, which stops main's 5 s fallback, so the
     * callback must eventually call `confirmClose()` or leave the window open
     * on purpose (Cancel). Subscribe once (App.tsx) -- several subscribers
     * could confirm while another is still asking.
     */
    onCloseRequested: (cb: () => void) => () => void
    confirmClose: () => void
    minimize: () => void
    /** Maximizes, or restores a maximized window. */
    maximize: () => void
    close: () => void
    isMaximized: () => Promise<boolean>
    onMaximizedChange: (cb: (maximized: boolean) => void) => () => void
  }
  settings: {
    get: () => Promise<AppSettings>
    update: (partial: AppSettingsUpdate) => Promise<AppSettings>
    /** Sources › Add folder…: picks a folder and adds it unless it is already a source, inside one, or holds one. */
    addSourceFolder: () => Promise<AddSourceFolderResult>
    /** Sources › ×: takes the folder off the list. Its visits are hidden; no file or row is deleted. */
    removeSourceFolder: (path: string) => Promise<RemoveSourceFolderResult>
    /** Undo of a removal: puts the folder back at `index`. Returns the list afterwards. */
    restoreSourceFolder: (path: string, index: number) => Promise<string[]>
    setResume: (recordingId: number | null, positionSeconds: number) => Promise<void>
    /** Generic native folder picker, used for the Import & export tab's default-folder fields. */
    pickFolder: (title: string) => Promise<string | null>
  }
  library: {
    /** Called once missing thumbnails were rebuilt after startup, also when that happened before subscribing. */
    onThumbnailsRepaired: (cb: () => void) => () => void
    /** Called when changes can't be saved to disk (true; the app keeps retrying), and once they are saved (false). */
    onSaveFailing: (cb: (failing: boolean) => void) => () => void
    /** Scans every source folder in turn, or only `sourcePath` when given (it must be listed). */
    scan: (sourcePath?: string) => Promise<ScanResult>
    getPatientTree: () => Promise<PatientTreeNode[]>
    /** Every patient in the library, also those the tree leaves out: Hide patient names must know them all. */
    getPatientNames: () => Promise<{ id: string; name: string }[]>
    /**
     * Guide §1: takes recordings whose files are gone from the source folders off the list, and returns the
     * ones with saved work to ask about. `openIds` (both sides of the player) are hidden but never removed;
     * a call made while a check runs joins it and updates them.
     */
    checkMissing: (openIds: number[]) => Promise<MissingCheckResult>
    /** "Delete permanently": checks the disk again, then removes what is still gone, with its saved work. No file is touched. */
    deleteMissing: (ids: MissingIds, openIds: number[]) => Promise<MissingDeleteResult>
    /**
     * What is open on both sides of the player: a missing recording's own work shows only while it is open.
     * True when this changed what is hidden, so lists of saved work must be read again.
     */
    setOpenRecordings: (openIds: number[]) => Promise<boolean>
    /** Those of `ids` still in the library and not hidden as missing. */
    shownRecordingIds: (ids: number[]) => Promise<number[]>
    /** "Keep": stays hidden, with its saved work, until the file is back. */
    keepMissing: (ids: MissingIds) => Promise<void>
    setStudyType: (recordingId: number, studyType: StudyType) => Promise<void>
    getRecording: (recordingId: number) => Promise<Recording | null>
    /** Undo of a capture: removes a `source = 'capture'` recording, its file, thumbnail, annotation base and playlist rows. */
    deleteCapture: (recordingId: number) => Promise<void>
    /** Guide §11 "Browse files on disk…": opens a file picker; picked files join the library (empty when cancelled). */
    importFiles: (options?: { borrow?: boolean }) => Promise<LibraryAddResult>
    /**
     * Guide §7 drag from Windows Explorer: the dropped files join the library exactly as `importFiles` picks do.
     * Paths must be absolute; a folder or missing path comes back in `skipped`, never walked.
     * With `borrow`, newly added rows are registered as borrowed (guide §7: asked about when compare closes).
     */
    addPaths: (paths: string[], options?: { borrow?: boolean }) => Promise<LibraryAddResult>
    /** Guide §12 / §15: everything dropped on the main window (absolute paths, in drop order). */
    dropToPlay: (paths: string[]) => Promise<DropToPlayResult>
    /** Guide §7 "Don't add": removes borrowed rows (files on disk untouched); rows with notes, bookmarks, drawings or playlist rows are kept and listed. */
    releaseBorrowed: (recordingIds: number[]) => Promise<{ removed: number[]; kept: { recordingId: number; fileName: string }[] }>
    /** Guide §7 "Add": keeps borrowed rows, filing each under `patientId` when its visit was borrow-created; `stayed` lists those that couldn't move. */
    keepBorrowed: (requests: { recordingId: number; patientId?: string | null }[]) => Promise<{ moved: number[]; stayed: number[] }>
    /** Guide §7 "Choose folders…": media files in the chosen folders matching `query` that no list of the library shows. */
    searchFolders: (query: string) => Promise<FolderSearchResult>
    /** Desktop, Documents, Downloads, Videos and Pictures -- those that exist on this PC. */
    defaultSearchFolders: () => Promise<string[]>
    saveCapture: (recordingId: number, frame: number, pngData: ArrayBuffer) => Promise<SaveResult>
    saveAnnotatedFrame: (
      recordingId: number,
      frame: number,
      pngData: ArrayBuffer,
      shapesJson: string,
      baseData: ArrayBuffer | null,
      /** True when the renderer composited onto the annotation's pristine base (it had the annotation loaded). */
      compositedFromBase: boolean,
      options: SaveAnnotatedOptions
    ) => Promise<SaveResult>
    saveCompareFrame: (recordingId: number, frame: number, pngData: ArrayBuffer) => Promise<SaveResult>
  }
  playback: {
    /** `hevc`: the HEVC profiles this renderer can decode; such a file needs no transcode. */
    ensurePlayable: (recordingId: number, hevc?: HevcSupport) => Promise<PlayableResult>
    /** Like `ensurePlayable`, but `cancelPreview(token)` abandons it (the chooser's preview); the transcode stops if nothing else waits on it. */
    preview: (recordingId: number, token: string, hevc?: HevcSupport) => Promise<PlayableResult>
    cancelPreview: (token: string) => void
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
    listAll: () => Promise<VideoNote[]>
    setFrame: (id: number, frame: number) => Promise<void>
  }
  annotations: {
    get: (recordingId: number) => Promise<Annotation | null>
  }
  playlists: {
    list: () => Promise<PlaylistSummary[]>
    /** Without its missing recordings (guide §1); `includeHidden` adds them, for the snapshot an Undo restores only. */
    getTree: (playlistId: number, options?: { includeHidden?: boolean }) => Promise<PlaylistDetail>
    create: (name: string) => Promise<PlaylistSummary>
    rename: (playlistId: number, name: string) => Promise<void>
    remove: (playlistId: number) => Promise<void>
    addRecording: (playlistId: number, recordingId: number, parentGroupId: number | null) => Promise<void>
    /** Inserts `recordingId` right after `afterRecordingId`'s row, the `occurrence`th from 0 in tree order (captures made during Play all, guide §5). */
    insertRecordingAfter: (playlistId: number, afterRecordingId: number, recordingId: number, occurrence: number) => Promise<void>
    addGroup: (playlistId: number, parentGroupId: number | null, name: string) => Promise<PlaylistItemNode>
    renameItem: (itemId: number, name: string) => Promise<void>
    removeItem: (itemId: number) => Promise<void>
    /**
     * Undo: writes snapshot items back at the end of `parentGroupId` (null: top level), without looking on
     * disk. Returns a line for each recording that could not be put back (unmasked: it names files).
     */
    restoreItems: (playlistId: number, parentGroupId: number | null, items: PlaylistItemNode[]) => Promise<string[]>
    moveItem: (itemId: number, direction: 'up' | 'down') => Promise<void>
    /** `null` moves the item to the playlist's top level. Goes in front of `beforeItemId`; null or without it, to the end. */
    moveItemToGroup: (itemId: number, newParentGroupId: number | null, beforeItemId?: number | null) => Promise<void>
    addLinkedFolder: (
      playlistId: number,
      parentGroupId: number | null,
      folderPath: string
    ) => Promise<LinkedFolderScanResult>
    rescanLinkedFolder: (itemId: number) => Promise<LinkedFolderScanResult>
    /** Read-only recursive media/dedup count for the "New playlist from folder…" preview dialog. */
    previewFolder: (folderPath: string) => Promise<FolderPreviewResult>
    /** Clears the one-time "NEW" badge (added_at) on every item in this playlist, after the user has viewed it once. */
    clearNewBadges: (playlistId: number) => Promise<void>
    selectFolder: () => Promise<string | null>
    /** Points a linked folder item (or an imported package, via `import.relink`) at a new path and rescans it. */
    relinkFolder: (itemId: number, newFolderPath: string) => Promise<LinkedFolderScanResult>
    findRelinkCandidates: (deadPath: string) => Promise<RelinkResult>
  }
  export: {
    estimate: () => Promise<ExportPlaylistOption[]>
    selectDestination: () => Promise<string | null>
    run: (request: ExportRequest) => Promise<ExportResult>
    preflight: (destinationFolder: string | null, playlistIds: number[], excludedItemIds?: number[]) => Promise<ExportPreflight>
    onProgress: (cb: (progress: ExportProgress) => void) => () => void
  }
  import: {
    selectPackageFolder: () => Promise<string | null>
    /** `run` comes back in this check's progress. A newer check, or an import, stops it. */
    verify: (folderPath: string, run: number) => Promise<ImportVerifyResult>
    resolveConflicts: (folderPath: string) => Promise<ImportConflicts>
    run: (folderPath: string, resolutions: ImportResolutions, run: number) => Promise<ImportRunResult>
    /** The default "Copy files to" folder, and a folder picker for changing it. */
    defaultCopyTo: () => Promise<string>
    selectCopyTo: () => Promise<string | null>
    relink: (packageId: string, newFolderPath: string) => Promise<void>
    onProgress: (cb: (progress: ImportProgress) => void) => () => void
  }
  converter: {
    listEncoders: () => Promise<ConverterEncoderSupport>
    readDicomDir: (rootPath: string) => Promise<DicomDirResult>
    /** Picks files, or a folder / DICOM CD, and sorts what is there. null when the dialog is cancelled. */
    selectSources: (mode: 'files' | 'folder') => Promise<ConverterSourceScan | null>
    selectDestination: () => Promise<string | null>
    /** All batches in one call: a second call could not tell the first one's jobs from an interrupted batch it replaces (N30). */
    enqueue: (batches: ConverterBatch[]) => Promise<ConverterJobState[]>
    cancelJob: (jobId: string) => Promise<void>
    /** Guide §17 queue controls. */
    pauseJob: (jobId: string) => Promise<void>
    /** Guide §17 one-file view: resolution, frame rate, duration and size of a source file. */
    sourceDetails: (filePath: string, kind: 'video' | 'image') => Promise<SourceDetails>
    resumeJob: (jobId: string) => Promise<void>
    removeJob: (jobId: string) => Promise<void>
    pauseAll: () => Promise<void>
    cancelAll: () => Promise<void>
    clearFinished: () => Promise<void>
    openOutput: (path: string) => Promise<void>
    showOutputInFolder: (path: string) => Promise<void>
    /**
     * Copies a DICOM disc/folder to a temporary folder on this PC and returns the copy's path (slow or scratched discs).
     * `keepRoots`: DICOM roots still in the source list, so earlier copies among them are not removed.
     * Null when stopped with `cancelDiscCopy`.
     */
    copyDiscToTemp: (rootPath: string, keepRoots: string[]) => Promise<string | null>
    /** Stops the running disc copy; given a finished copy's path, removes that copy instead (unless a job reads it). */
    cancelDiscCopy: (copy?: string) => Promise<void>
    /** Percent of the disc's bytes copied so far. Returns an unsubscribe function. */
    onDiscCopyProgress: (cb: (percent: number) => void) => () => void
    getQueueState: () => Promise<ConverterQueueState | null>
    /** The live queue (E-13): what is queued, running or finished right now. */
    getJobs: () => Promise<ConverterJobState[]>
    clearQueueState: () => Promise<void>
    onProgress: (cb: (jobs: ConverterJobState[]) => void) => () => void
  }
  projector: {
    /** Opens the projector window for this recording (brings it forward if it is already open). True once it is open. */
    open: (recordingId: number) => Promise<boolean>
    /** Closes the projector window if it is open. */
    close: () => void
    /** Whether the projector window is open right now (the Stage asks when it mounts). */
    isOpen: () => Promise<boolean>
    setBlank: (blank: boolean) => void
    pushSync: (payload: ProjectorSyncPayload) => void
    /** The header text for a recording; null when it is not in the library. */
    headerFor: (recordingId: number, hideNames: boolean) => Promise<ProjectorHeader | null>
    /** The only settings the projector window reads (F38): no folder paths, which can carry patient names. */
    settings: () => Promise<ProjectorSettings>
    /** Returns an unsubscribe function. */
    onSync: (cb: (payload: ProjectorSyncPayload) => void) => () => void
    /** Fires when the projector window closes, however that happened (Close, or the user closing it directly). Returns an unsubscribe function. */
    onClosed: (cb: () => void) => () => void
  }
}
