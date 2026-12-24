import { create } from 'zustand'
import type {
  Annotation,
  AppSettings,
  AppSettingsUpdate,
  BorrowedRecording,
  Mark,
  MissingAsk,
  MissingCheckResult,
  PatientTreeNode,
  PlaylistDetail,
  PlaylistItemNode,
  PlaylistSummary,
  ProjectorSyncPayload,
  Recording,
  StudyType,
  VideoNote
} from '@shared/types'
import { annotationAfterLoad } from '../lib/annotationAfterLoad'
import { queueAfterRemoveAll, queueIndexAfterReload, queueIndexAfterSelect } from '../lib/playQueueIndex'
import { dropPlayStart } from '../lib/dropPlay'
import { displayedPatients, displayedText, missingQuestion, namesWhileLoading, queryAfterHideChange, readLibrary, resumeOffer, resumeSeekFor, selectionStopsPlayAll, withStudyType } from '../lib/storeRules'
import { deletePlaylistThenReload, restorePlaylistItems, restoreSummary } from './restorePlaylist'
import { INITIAL_SETTINGS } from './initialSettings'
import { shouldSaveResume, type ResumePoint } from '../lib/resumeThrottle'
import { createLatestRequest } from '../lib/latestRequest'
import { cleanIpcError } from '../lib/ipcError'
import { hevcSupported } from '../lib/hevcSupport'
import { playbackAnswerPatch, videoNotesAfterLoad } from '../lib/staleLoads'
import { guardedTabChange, leaveGuardApplies, offsetAfterLeftSelect, offsetAfterLinkToggle, offsetAfterRightSelect, reopensRightSide, repeatOnCompareOpen, rightReloads, swapOffset, swapPlan } from '../lib/compareRules'
import { INITIAL_CONVERTER_FORM, formAfterHideChange, type ConverterForm } from '../lib/converterForm'
import { playOnceLoaded, type KindFilter, type PlayCarry, type StudyFilter } from '../lib/fileStep'
import { blankToggle, createSyncMemory, projectorOpenPatch, projectorToggle } from '../lib/projectorMirror'
import { setHandoff, snapshotSide, swapHandoffEntries } from '../lib/drawingHandoff'
import { carryOutKeepDecision, keepQuestion, markShown, mergeKeepItems, planCompareClose, type KeepDecision } from '../lib/compareBorrow'
import { sidePlace } from '../lib/sidePlaces'
import { playlistCopy } from '../lib/playlistUndo'
import { describeRescan } from '../lib/playlistAdd'
import { folderLabel, searchOpened, searchTyped } from '../lib/patientSearch'
import { createNewestLoad } from '../lib/newestLoad'
import { checkWhileOpen, openIds } from '../lib/missingCheck'
import { forSources, NO_SCANS, scanEnded, scanMessage, scanRead, scanStarted, type ScanStatus } from '../lib/scanStatus'

export type Tab = 'player' | 'playlists' | 'converter'
export type SideTab = 'search' | 'sources' | 'bookmarks' | 'notes' | 'lists'
export type SettingsSection = 'general' | 'playback' | 'importExport' | 'shortcuts' | 'about'

export type RelinkTarget =
  | { kind: 'linked_folder'; itemId: number; deadPath: string }
  | { kind: 'imported_package'; packageId: string; deadPath: string }

const RECENT_RECORDINGS_KEY = 'ecm.recentRecordingIds'

function loadRecentRecordingIds(): number[] {
  try {
    const raw = localStorage.getItem(RECENT_RECORDINGS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : []
  } catch {
    return []
  }
}

function saveRecentRecordingIds(ids: number[]): void {
  try {
    localStorage.setItem(RECENT_RECORDINGS_KEY, JSON.stringify(ids))
  } catch {
    // per-viewer convenience only -- ignore storage failures
  }
}

export function flattenRecordings(items: PlaylistItemNode[]): Recording[] {
  const out: Recording[] = []
  for (const item of items) {
    if (item.kind === 'recording' && item.recording) out.push(item.recording)
    else out.push(...flattenRecordings(item.children))
  }
  return out
}

export function patientIdForRecording(patients: PatientTreeNode[], recording: Recording): string | null {
  if (recording.assessmentId === null) return null
  for (const p of patients) {
    if (p.assessments.some((a) => a.id === recording.assessmentId)) return p.id
  }
  return null
}

function findRecordingById(patients: PatientTreeNode[], recordingId: number): Recording | null {
  for (const p of patients) {
    for (const a of p.assessments) {
      const rec = a.recordings.find((r) => r.id === recordingId)
      if (rec) return rec
    }
  }
  return null
}

export interface CompareKeepItem {
  recording: Recording
  /** The patient it's filed under now. */
  patientId: string | null
  /** False when its folder visit was already in the library: it can't be filed under another patient. */
  visitCreated: boolean
}

export interface SelectOptions {
  /** Play all's own step (next, previous, random, start): it doesn't stop Play all (guide §12). */
  playAllStep?: boolean
}

interface PlayQueue {
  /** Null for a drop's queue (guide §12 "Dropped files"): no playlist to re-read, delete or add captures to. */
  playlistId: number | null
  /** Tells two drop queues apart (their `playlistId` is null alike). */
  dropId?: number
  playlistName: string
  items: Recording[]
  index: number
  /** The last step went to an earlier item. */
  goingBack?: boolean
  /** Files passed over because they can't be played (guide §12). */
  skippedIds?: number[]
}

// Identifies a given `undoToast` independent of its text, so two toasts
// with identical wording (e.g. deleting two same-named playlists within the
// 6s window) can't dismiss each other's timer early via string equality.
let undoToastSeq = 0
let toastSeq = 0
let dropQueueSeq = 0
/** The resume point last sent to main, so an unchanged one (e.g. while paused) isn't re-written every 5 s. */
let lastSavedResume: ResumePoint | null = null

interface AppState {
  tab: Tab
  setTab: (tab: Tab) => void

  settings: AppSettings
  settingsOpen: boolean
  settingsSection: SettingsSection
  openSettings: (section?: SettingsSection) => void
  closeSettings: () => void
  setSettingsSection: (section: SettingsSection) => void
  /** False until the settings have been read: `settings` is then `INITIAL_SETTINGS`, not the user's choices. */
  settingsLoaded: boolean
  loadSettings: () => Promise<void>
  updateSettings: (partial: AppSettingsUpdate) => Promise<void>
  /** Sources › Add folder…: picks a folder, adds it (or says why not) and scans it (M1, M2). */
  addSourceFolder: () => Promise<void>
  /** Sources › ×: takes a source off the list at once, hiding its patients, with Undo (M3). */
  removeSourceFolder: (path: string) => Promise<void>

  /** The Converter's sources and options, kept while another tab is shown (N125). */
  converterForm: ConverterForm
  setConverterForm: (patch: Partial<ConverterForm> | ((form: ConverterForm) => Partial<ConverterForm>)) => void

  searchOpen: boolean
  openSearch: () => void
  closeSearch: () => void

  importOpen: boolean
  importInitialFolder: string | null
  openImport: (initialFolder?: string | null) => void
  closeImport: () => void

  exportOpen: boolean
  exportInitialPlaylistId: number | null
  openExport: (initialPlaylistId?: number | null) => void
  closeExport: () => void

  relinkTarget: RelinkTarget | null
  openRelink: (target: RelinkTarget) => void
  closeRelink: () => void

  /** The tree as displayed: names masked when Settings › Hide patient names is on (see lib/patientMask). */
  patients: PatientTreeNode[]
  /** The unmasked tree, for masking display text (paths, folder names) -- never render names from it. */
  rawPatients: PatientTreeNode[]
  /** Every library patient, also those not in the tree (removed source, missing files): what masking looks for. */
  patientNames: { id: string; name: string }[]
  /** Behind `scanning` and `scanError`, which follow it. */
  scanStatus: ScanStatus
  scanning: boolean
  scanError: string | null
  loadPatients: () => Promise<void>
  /** Saves a recording's study type and shows it everywhere it is open (N132). */
  setStudyType: (recordingId: number, studyType: StudyType) => Promise<void>
  /** The last patient-tree read failed (F99: the status dot says so instead of "connected"). */
  libraryReadFailed: boolean
  /** Bumped after a capture/annotation save so thumbnails re-load even when the file path is unchanged. */
  thumbVersion: number
  /**
   * Re-fetch the patient tree (and the open playlist) after a save added or
   * overwrote a picture. `bustThumbs` (an in-place overwrite: same path, new
   * pixels) also bumps `thumbVersion` so images at unchanged paths re-load.
   */
  refreshAfterLibrarySave: (opts?: { bustThumbs?: boolean }) => Promise<void>
  /** Scans every source folder, or only `source` (a just-added one). */
  rescan: (source?: string) => Promise<void>
  /** Guide §1: takes recordings whose files are gone off the list. Automatic, so a failure changes and shows nothing. */
  checkMissing: () => Promise<void>
  /** Missing recordings with saved work, waiting for Delete permanently or Keep. */
  missingPrompt: MissingAsk | null
  /** Bumped whenever missing files, or files found again, may have changed what is hidden, so open lists of saved work read it again. */
  missingVersion: number
  resolveMissing: (choice: 'delete' | 'keep') => Promise<void>

  query: string
  /** Typing lists by text again, no longer one patient. */
  setQuery: (query: string) => void
  /** The one patient the Search panel lists, opened from a bookmark or Ctrl+K: a name can fit several (N119). */
  onlyPatientId: string | null
  /** The source the Search panel is filtered by (as chosen; see `effectiveSourceFilter`). */
  sourceFilter: string | null
  setSourceFilter: (source: string | null) => void

  panelOpen: boolean
  sideTab: SideTab
  togglePanel: (tab: SideTab) => void
  /** Opens the side panel on `tab` (never closes it, unlike togglePanel). */
  showSidePanel: (tab: SideTab) => void

  selectedPatientId: string | null
  /** The file list's filters; kept here so the Stage's previous / next arrows walk the same visible list. */
  fileKindFilter: KindFilter
  fileStudyFilter: StudyFilter
  setFileKindFilter: (kind: KindFilter) => void
  setFileStudyFilter: (studyType: StudyFilter) => void
  selectedRecording: Recording | null
  /** Bumped by every `selectRecording` that goes through, so Stage can tell a later pick from its own. */
  selectionSeq: number
  /** The Repeat button (R). Here so Compare can turn it on and put it back. */
  repeat: boolean
  repeatBeforeCompare: boolean
  toggleRepeat: () => void
  /**
   * Opens a recording. If a navigation guard is set (Stage, while drawings are
   * unsaved) it may hold the switch for a Save / Discard / Cancel choice;
   * `onSelected` runs only when the switch actually happens.
   */
  selectRecording: (recording: Recording, patientId: string | null, onSelected?: () => void, opts?: SelectOptions) => void
  /** Returns true if it took over (and will call `proceed` itself, or never on Cancel). `reason` 'close' = closing the app. */
  navigationGuard: ((proceed: () => void, reason?: 'navigate' | 'close') => boolean) | null
  setNavigationGuard: (guard: ((proceed: () => void, reason?: 'navigate' | 'close') => boolean) | null) => void
  /** Most-recently-opened recording ids, newest first -- backs the Search-everything modal's empty state. */
  recentRecordingIds: number[]

  playbackPath: string | null
  playbackLoading: boolean
  /** Why the selected video couldn't be made playable (transcode failed). Reset by each loadPlayback; pictures never set it. */
  playbackError: string | null
  loadPlayback: (recordingId: number) => Promise<void>

  /** Saved drawing annotation for the selected picture (null for videos or un-annotated pictures). */
  annotation: Annotation | null
  /** The picture whose saved drawings could not be read (N93). */
  drawingsUnreadFor: number | null
  loadAnnotation: (recordingId: number) => Promise<void>

  currentFrame: number
  setCurrentFrame: (frame: number) => void
  /** Ask the Stage to jump to a frame (note times, time-line marks, search). It clears this once done. */
  /** `recordingId`: the recording the frame belongs to -- applied only once that recording's media has loaded. */
  /** A jump asked for as a frame, or as seconds (which needs no frame rate). */
  seekRequest: { frame: number; seconds?: number; recordingId: number; nonce: number; at: number } | null
  requestSeekToFrame: (frame: number, recordingId?: number) => void
  clearSeekRequest: () => void
  /** Show a patient in the side Search panel (bookmarks, search results). */
  /** False, with a message, when the patient is no longer listed. */
  goToPatient: (patientId: string) => boolean

  marks: Mark[]
  loadMarks: () => Promise<void>
  addMark: (kind: 'patient' | 'file', refId: string, note: string) => Promise<void>
  updateMark: (id: number, note: string) => Promise<void>
  removeMark: (id: number) => Promise<void>

  videoNotes: VideoNote[]
  loadVideoNotes: (recordingId: number) => Promise<void>
  addVideoNote: (recordingId: number, frame: number, note: string) => Promise<void>
  updateVideoNote: (id: number, note: string) => Promise<void>
  removeVideoNote: (id: number) => Promise<void>
  moveVideoNote: (id: number, frame: number) => Promise<void>

  toast: string | null
  /** `durationMs` defaults to 2.5 s; use longer for messages the user must read (e.g. save warnings). */
  showToast: (message: string, durationMs?: number) => void

  /** A toast with an "Undo" action, auto-dismissed after `durationMs` unless clicked first. `id` (not `message`) is what identifies a given toast, so two toasts with identical text (e.g. deleting two same-named playlists within the window) can't dismiss each other early. */
  undoToast: { id: number; message: string; onUndo: () => void; tone?: 'success'; key?: string } | null
  /** `key` lets a caller dismiss this specific toast later (e.g. a capture's Undo once that picture is edited). */
  showUndoToast: (message: string, onUndo: () => void, durationMs?: number, tone?: 'success', key?: string) => void
  dismissUndoToast: () => void

  playlists: PlaylistSummary[]
  loadPlaylists: () => Promise<void>
  createPlaylist: (name: string) => Promise<PlaylistSummary>
  renamePlaylist: (playlistId: number, name: string) => Promise<void>
  /** Rejects only when the delete failed; a list that couldn't be read again afterwards is in `reloadError`. */
  removePlaylist: (playlistId: number) => Promise<{ reloadError: string | null }>
  /** Deletes a playlist immediately, then offers a 6s "Undo" toast that recreates it (best-effort) from a pre-delete snapshot. */
  deletePlaylistWithUndo: (playlistId: number) => Promise<void>
  /** Bumped by Settings › "Show tips again" so the first-run tips restart from tip 1. */
  tipsReplay: number
  replayTips: () => void
  /** Guide §10: deleting asks first (App renders the confirm), then offers Undo. */
  deleteConfirm: { playlistId: number; name: string } | null
  requestDeletePlaylist: (playlistId: number) => void
  cancelDeletePlaylist: () => void
  /** Recreates a deleted playlist from a pre-delete `PlaylistDetail` snapshot, using the normal create/add actions in original depth-first order. Best-effort -- partial failures are reported, not retried. */
  restorePlaylistFromSnapshot: (snapshot: PlaylistDetail) => Promise<void>

  activePlaylistId: number | null
  playlistDetail: PlaylistDetail | null
  selectPlaylist: (playlistId: number | null) => Promise<void>
  refreshActivePlaylist: () => Promise<void>

  addRecordingToPlaylist: (playlistId: number, recordingId: number, parentGroupId: number | null) => Promise<void>
  addGroup: (playlistId: number, parentGroupId: number | null, name: string) => Promise<PlaylistItemNode>
  renameItem: (itemId: number, name: string) => Promise<void>
  removeItem: (itemId: number) => Promise<void>
  moveItem: (itemId: number, direction: 'up' | 'down') => Promise<void>
  /** In front of `beforeItemId`; null or without it, to the end. */
  moveItemToGroup: (itemId: number, newParentGroupId: number | null, beforeItemId?: number | null) => Promise<void>
  rescanLinkedFolder: (itemId: number) => Promise<void>
  addCurrentRecordingToActivePlaylist: () => Promise<void>

  playQueue: PlayQueue | null
  /**
   * Whether the file being opened plays once it has loaded. Here, not in the Stage: Play all can start from
   * another tab, before there is one (N77). Every selection clears it; its `onSelected` may then set it.
   */
  playCarry: PlayCarry | null
  setPlayCarry: (carry: PlayCarry | null) => void
  startPlayAll: (playlistId: number) => Promise<void>
  stopPlayAll: () => void
  /**
   * Re-reads the playing playlist after it changed (e.g. a capture inserted
   * during Play all, guide §5), keeping the current position: the same
   * recording, at the same occurrence count if it appears more than once.
   */
  reloadPlayQueue: () => Promise<void>
  /**
   * Guide §12 drop to play: one recording opens and loops (Repeat on); several play in order with the
   * Play-all bar named `label`. Starts only if the switch happens (a Cancel on the leave prompt starts nothing).
   */
  startDropPlay: (recordings: Recording[], label: string) => void
  removeFromPlayQueue: (recordingId: number) => void
  /** `onSelected` runs only if the switch happens (unsaved drawings may hold it for a choice). */
  /** Notes that Play all passes over this file; returns how many it has skipped so far. */
  markQueueSkipped: (recordingId: number) => number
  playQueueNext: (onSelected?: () => void) => void
  playQueuePrev: (onSelected?: () => void) => void
  playQueueRandom: (onSelected?: () => void) => void

  compareOpen: boolean
  compareRecording: Recording | null
  /** Goes up each time a recording is put on the right side, so the panel loads it (not when its details change). */
  compareLoadSeq: number
  /** The right side's file could not be shown: choosing it again tries again. */
  compareLoadFailed: boolean
  compareLinked: boolean
  compareActivePane: 0 | 1
  /** Ctrl+D / the compare button: closes compare when open, otherwise opens the chooser. */
  toggleCompare: () => void
  /** `recordingId` was deleted: compare closes if its right side shows it, with no question to ask. */
  dropCompareRecording: (recordingId: number) => void
  /** Guide §7 chooser window: 'open' starts compare; 'right' replaces only the right side. */
  compareChooser: { target: 'open' | 'right' } | null
  openCompareChooser: (target: 'open' | 'right') => void
  closeCompareChooser: () => void
  /** Puts `recording` on the right side and shows compare. */
  chooseCompareRecording: (recording: Recording) => void
  /** Swap: the right recording moves to the left and vice versa, each side's unsaved drawings travelling with its recording (no prompt). */
  swapCompare: () => void
  /** Right side, reported by ComparePanel: unsaved drawings (incl. a typed label). */
  compareRightUnsaved: number
  /** Seconds the next right-side recording should start at (Swap keeps each side where it was). */
  compareStartTime: number | null
  /** Linked playback keeps this gap: right time = left time + offset (seconds). A new file on either side resets it. */
  compareOffset: number
  /** Asked before an action would drop the right side's unsaved drawings. */
  compareDiscardPrompt: { proceed: () => void } | null
  resolveCompareDiscard: (discard: boolean) => void
  /** L / the Linked button. Linking again keeps the gap between `times` (where the two sides stand), when given. */
  toggleCompareLink: (times?: { left: number; right: number } | null) => void
  setCompareActivePane: (pane: 0 | 1) => void
  /** Guide §7: files the chooser added from This PC as borrowed (asked about, or released, when compare closes). */
  compareBorrowed: BorrowedRecording[]
  /** Recordings put on the right side during this compare session. */
  compareShownIds: number[]
  /** Reports files the chooser just borrowed; released at once if compare and the chooser have both closed meanwhile. */
  addCompareBorrowed: (borrowed: BorrowedRecording[]) => void
  /** Guide §7 "add the file to a patient (and, if you like, to a playlist)?" -- asked after compare closes. */
  compareKeepPrompt: { items: CompareKeepItem[] } | null
  /** `null` = "Don't add" for all (also Esc/backdrop). Unticked files are declined too. */
  resolveCompareKeep: (decision: KeepDecision | null) => Promise<boolean>
  /** The app is closing: asks about borrowed files as closing compare does, then runs `close` (ND9). */
  settleBorrowsBeforeClose: (close: () => void) => void

  /** The projector window: toggled from the top toolbar or U; it follows whichever file is opened. */
  projectorOpen: boolean
  projectorBlank: boolean
  /** Closes it when open; otherwise opens it on the selected recording (nothing without one). */
  toggleProjector: () => void
  /** K: black screen on / off (only while open). */
  toggleProjectorBlank: () => void
  /** The window's real state, from the main process (it closed, or this renderer just started). */
  setProjectorOpen: (open: boolean) => void

  resumePrompt: { recording: Recording; patientId: string | null; positionSeconds: number } | null
  checkResumePrompt: () => void
  dismissResumePrompt: () => void
  applyResumePrompt: () => void

  resumeSeek: { recordingId: number; seconds: number } | null
  /** The saved position for `recordingId`, once; null when the pending one belongs to another recording. */
  consumeResumeSeek: (recordingId: number | null | undefined) => number | null
  saveResumePoint: (recordingId: number, positionSeconds: number) => void
}

/** Syncs to the open projector window; the last one is what it freezes on while another tab is open. */
export const projectorMemory = createSyncMemory(
  (payload) => window.api.projector.pushSync(payload),
  () => useAppStore.getState().projectorOpen
)

const loadPatientTree = createNewestLoad({
  read: () => readLibrary(window.api.library, (names) => useAppStore.setState((s) => ({ patientNames: namesWhileLoading(s.patientNames, names) }))),
  apply: (read) => useAppStore.setState((s) => ({ ...read, patients: displayedPatients(read.rawPatients, s.settings.hidePatientNames), libraryReadFailed: false })),
  failed: () => useAppStore.setState({ libraryReadFailed: true })
})

function closeCompareNow(): void {
  const { getState: get, setState: set } = useAppStore
  set({
    compareOpen: false,
    compareRecording: null,
    compareLinked: true,
    compareOffset: 0,
    compareActivePane: 0,
    compareChooser: null,
    compareRightUnsaved: 0,
    // F55: the next compare starts fresh, not at a leftover time or with a stale question.
    compareStartTime: null,
    compareDiscardPrompt: null,
    repeat: get().repeatBeforeCompare
  })
  void settleCompareBorrows()
}

/** Runs `proceed` now, or after the user agrees to drop the right side's unsaved drawings. */
function guardRightDrawings(proceed: () => void): void {
  const state = useAppStore.getState()
  if (state.compareRightUnsaved > 0) useAppStore.setState({ compareDiscardPrompt: { proceed } })
  else proceed()
}

/**
 * True while Swap itself selects the right recording, so `selectRecording` doesn't turn that
 * back into a swap and skips the navigation guard (Swap carries both sides' drawings over).
 */
let swapping = false

/**
 * Swap: the right recording moves to the left and vice versa, each keeping its
 * place and its own drawings (guide §7) -- no discard or leave prompt. When the
 * recordings differ, each side's layer is snapshotted and handed to the side that
 * receives its recording. `then` runs after the swap's own selection callback
 * (e.g. a caller's seek request).
 */
function swapSides(then?: () => void): void {
  const { getState: get, setState: set } = useAppStore
  const left = get().selectedRecording
  const right = get().compareRecording
  if (!left || !right) return
  setHandoff(swapHandoffEntries(left.id, right.id, snapshotSide('left'), snapshotSide('right')))
  // Each side keeps its place. One not reached yet (its video still loads) waits in the store or the right side.
  const { seekRequest, compareStartTime } = get()
  const asked = seekRequest?.recordingId === left.id ? (seekRequest.seconds ?? (left.fps ? seekRequest.frame / left.fps : null)) : null
  const place = sidePlace('right')
  // Swapped from another tab, there is no left video to read: its last frame then.
  const leftLive = sidePlace('left').live ?? (left.fps ? get().currentFrame / left.fps : null)
  const plan = swapPlan({ live: leftLive, pending: asked }, { live: place.live, pending: compareStartTime ?? place.pending })
  const offset = get().compareOffset
  swapping = true
  try {
    get().selectRecording(right, patientIdForRecording(get().patients, right), () => {
      set({
        compareRecording: left,
        compareLoadSeq: get().compareLoadSeq + 1,
        compareOffset: swapOffset(offset),
        compareStartTime: plan.compareStartTime,
        // N103: a borrowed file opened on the left counts as shown there, so closing compare asks about it.
        compareShownIds: markShown(get().compareShownIds, left.id)
      })
      const seconds = plan.leftSeek
      if (seconds !== null) set((st) => ({ seekRequest: { frame: 0, seconds, recordingId: right.id, nonce: (st.seekRequest?.nonce ?? 0) + 1, at: Date.now() } }))
      then?.()
    })
  } finally {
    swapping = false
  }
}

/**
 * Hides patient names in `text` while Hide patient names is on (display only). Every toast goes through
 * it, because main-process error text often carries a patient-named path (F49).
 */
export function maskForDisplay(text: string): string {
  const { settings, patientNames } = useAppStore.getState()
  return displayedText(text, settings.hidePatientNames, patientNames)
}

function openRecordingIds(): number[] {
  const { selectedRecording, compareRecording } = useAppStore.getState()
  return openIds(selectedRecording, compareRecording)
}

/** Checks for missing files running now (a rescan's own can overlap an automatic one). */
let missingChecks = 0
let answeringMissing = false

/** One check for missing files; a recording opened while it runs is reported too, so its row is not removed. */
async function findMissing(): Promise<MissingCheckResult> {
  missingChecks++
  try {
    return await checkWhileOpen({
      open: openRecordingIds,
      check: (ids) => window.api.library.checkMissing(ids),
      onOpenChanged: (changed) =>
        useAppStore.subscribe((now, before) => {
          if (now.selectedRecording !== before.selectedRecording || now.compareRecording !== before.compareRecording) changed()
        })
    })
  } finally {
    missingChecks--
  }
}

/** Applies one step of a scan's status to what the panels show. */
function setScan(step: (status: ScanStatus) => ScanStatus): void {
  useAppStore.setState((s) => {
    const scanStatus = step(s.scanStatus)
    return { scanStatus, scanning: scanStatus.running > 0, scanError: scanMessage(scanStatus) }
  })
}

/** Reloads the patient list after work that is done: a failed read is not a failure of that work (N118). */
async function reloadAfter(done: string): Promise<void> {
  try {
    await useAppStore.getState().loadPatients()
  } catch (err) {
    useAppStore.getState().showToast(`${done}, but the patient list could not be reloaded: ${cleanIpcError(err) || 'unknown error'}`, 5000)
  }
}

/**
 * The Play all queue without the recordings that are gone. The one on screen stays, so it plays on; it
 * leaves once it is closed (see the subscription at the end of this file).
 */
async function refreshPlayQueue(): Promise<void> {
  const { getState: get } = useAppStore
  const q = get().playQueue
  if (!q) return
  if (q.playlistId !== null) return get().reloadPlayQueue()
  // A drop's queue has no playlist to re-read.
  const shown = new Set(await window.api.library.shownRecordingIds(q.items.map((r) => r.id)))
  const latest = get().playQueue
  if (!latest || latest.playlistId !== null || latest.dropId !== q.dropId) return
  const open = openRecordingIds()
  for (const { id } of q.items) if (!shown.has(id) && !open.includes(id)) get().removeFromPlayQueue(id)
}

/**
 * After what is hidden may have changed (files went missing, or a scan or an import found them again):
 * playlists, bookmarks, notes, Play all and the resume offer follow. Never rejects.
 */
export async function refreshAfterMissing(): Promise<void> {
  const { getState: get, setState: set } = useAppStore
  set((s) => ({ missingVersion: s.missingVersion + 1 }))
  const results = await Promise.allSettled([
    get().activePlaylistId !== null ? get().refreshActivePlaylist() : get().loadPlaylists(),
    get().loadMarks(),
    refreshPlayQueue()
  ])
  for (const r of results) if (r.status === 'rejected') console.warn('[library] refresh after the missing-files check failed:', r.reason)
  // Asked of main: a recording known only through a playlist's linked folder is not in the patient tree.
  const resume = get().resumePrompt
  if (resume) {
    const shown = await window.api.library.shownRecordingIds([resume.recording.id]).catch(() => null)
    if (shown?.length === 0 && get().resumePrompt === resume) set({ resumePrompt: null })
  }
  // A patient who left the list is not left selected: Bookmarks would offer to bookmark them again.
  const { selectedPatientId, selectedRecording, rawPatients } = get()
  if (selectedPatientId && !selectedRecording && !rawPatients.some((p) => p.id === selectedPatientId)) set({ selectedPatientId: null })
}

function askAboutMissing(ask: MissingAsk): void {
  // While an answer is being carried out, what else is missing waits for the next check.
  if (answeringMissing) return
  useAppStore.setState((s) => ({ missingPrompt: missingQuestion(ask, s.libraryReadFailed, s.missingPrompt) }))
}

function keptMessages(kept: { fileName: string }[]): string[] {
  return kept.map((k) => `Kept ${maskForDisplay(k.fileName)} — it has notes, bookmarks or drawings.`)
}

/** Releases borrowed files without asking; only a file kept for its saved data, or a failure, is mentioned. */
async function releaseQuietly(recordingIds: number[]): Promise<void> {
  const { getState: get } = useAppStore
  try {
    const { removed, kept } = await window.api.library.releaseBorrowed(recordingIds)
    if (kept.length) get().showToast(keptMessages(kept).join(' '), 5000)
    if (removed.length || kept.length) await get().refreshAfterLibrarySave()
  } catch (err) {
    get().showToast(cleanIpcError(err) || 'Couldn’t remove the files borrowed for compare.', 5000)
  }
}

/**
 * Guide §7, compare (or its chooser, before compare opened) has closed: the
 * borrowed file now on the left is kept, borrowed files never shown on the
 * right are released silently, and the ones shown there are asked about.
 */
function settleCompareBorrows(): Promise<void> {
  // Started at once: it takes this session's files before another compare can add its own.
  borrowsSettled = Promise.allSettled([borrowsSettled, askAboutBorrows()]).then(() => undefined)
  return borrowsSettled
}

/** The app closes once the keep question is answered. */
let proceedAfterKeep: (() => void) | null = null
let borrowsSettled: Promise<void> = Promise.resolve()

function closeAfterKeep(): void {
  const proceed = proceedAfterKeep
  proceedAfterKeep = null
  proceed?.()
}

async function askAboutBorrows(): Promise<void> {
  const { getState: get, setState: set } = useAppStore
  const { compareBorrowed, compareShownIds, selectedRecording } = get()
  set({ compareShownIds: [] })
  if (compareBorrowed.length === 0) return
  set({ compareBorrowed: [] })
  const plan = planCompareClose({ borrowed: compareBorrowed.map((b) => b.recordingId), shown: compareShownIds, leftId: selectedRecording?.id ?? null })
  const ask = [...plan.prompt]
  try {
    if (plan.keepSilently.length) await window.api.library.keepBorrowed(plan.keepSilently.map((recordingId) => ({ recordingId })))
  } catch (err) {
    // The app is closing: nobody would read the message, so ask about it like the others.
    if (proceedAfterKeep) ask.push(...plan.keepSilently)
    // Left registered, it would be removed at the next startup: say so.
    get().showToast(cleanIpcError(err) || 'Couldn’t keep the file on the left in the library; it may be removed when the app restarts.', 6000)
  }
  if (plan.release.length) await releaseQuietly(plan.release)
  if (ask.length === 0) return
  // The prompt shows each file as it is filed now.
  const loaded = await get().loadPatients().then(
    () => true,
    () => false
  )
  const raw = get().rawPatients
  const visitCreated = new Map(compareBorrowed.map((b) => [b.recordingId, b.visitCreated]))
  // A file that only looks gone after a failed load stays registered, so the next startup tidies it up.
  const { items, release } = keepQuestion<CompareKeepItem>(ask, loaded, (id) => {
    const recording = findRecordingById(raw, id)
    return recording ? { recording, patientId: patientIdForRecording(raw, recording), visitCreated: visitCreated.get(id) ?? false } : null
  })
  if (release.length) await releaseQuietly(release)
  // A prompt still open from an earlier close gets these files too.
  if (items.length) set({ compareKeepPrompt: { items: mergeKeepItems(get().compareKeepPrompt?.items ?? null, items) } })
}

/**
 * One Play all step to `q.items[index]`, made only if the switch happens (unsaved drawings may hold it for
 * a choice). The queue may be re-read meanwhile: it then points at the same occurrence actually opened (F51).
 */
function stepPlayQueue(q: PlayQueue, index: number, onSelected?: () => void): void {
  const { getState: get, setState: set } = useAppStore
  const target = q.items[index]
  get().selectRecording(
    target,
    patientIdForRecording(get().patients, target),
    () => {
      // N77: each step plays by itself, unless `onSelected` says otherwise (the file arrows keep a paused video paused).
      set({ playCarry: playOnceLoaded(target.id) })
      onSelected?.()
      const latest = get().playQueue
      if (!latest || latest.playlistId !== q.playlistId || latest.dropId !== q.dropId) return
      const at = queueIndexAfterSelect(q.items, index, latest.items)
      if (at !== null) set({ playQueue: { ...latest, index: at, goingBack: index < q.index } })
    },
    { playAllStep: true }
  )
}

/**
 * Runs `start` with Compare closed (N79): nothing moves on by itself there, and a first item already on the
 * right side would only swap the sides. Unsaved drawings on the right are asked about first.
 */
function startOutsideCompare(start: () => void): void {
  if (!useAppStore.getState().compareOpen) start()
  else
    guardRightDrawings(() => {
      closeCompareNow()
      start()
    })
}

/** Newest-request trackers for the per-recording loads (see loadPlayback / loadVideoNotes). */
const playbackRequests = createLatestRequest()
const videoNoteRequests = createLatestRequest()
const annotationRequests = createLatestRequest()
/** Recording the current `videoNotes` list belongs to, so a failed reload of it keeps the list. */
let videoNotesRecordingId: number | null = null

/** Newly read settings, with what follows them: the displayed tree's names, the patient search and the Converter's De-identify box. */
function settingsPatch(state: AppState, settings: AppSettings): Partial<AppState> {
  return {
    settings,
    settingsLoaded: true,
    patients: displayedPatients(state.rawPatients, settings.hidePatientNames),
    query: queryAfterHideChange(state.query, state.settings.hidePatientNames, settings.hidePatientNames),
    onlyPatientId: state.settings.hidePatientNames === settings.hidePatientNames ? state.onlyPatientId : null,
    converterForm: formAfterHideChange(state.converterForm, state.settings.hidePatientNames, settings.hidePatientNames)
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  tab: 'player',
  setTab: (tab) => {
    // Leaving the Player unmounts the Stage (and the compare panel): the left side's unsaved drawings
    // get the same Save / Discard / Cancel question as switching recordings (A-61).
    guardedTabChange(
      { from: get().tab, to: tab, compareOpen: get().compareOpen },
      { askLeft: (proceed) => get().navigationGuard?.(proceed) ?? false, askRight: guardRightDrawings, go: () => set({ tab }) }
    )
  },

  settings: INITIAL_SETTINGS,
  settingsLoaded: false,
  settingsOpen: false,
  settingsSection: 'general',
  openSettings: (section) => set((state) => ({ settingsOpen: true, settingsSection: section ?? state.settingsSection })),
  closeSettings: () => set({ settingsOpen: false }),
  setSettingsSection: (section) => set({ settingsSection: section }),
  loadSettings: async () => {
    const settings = await window.api.settings.get()
    set((state) => settingsPatch(state, settings))
  },
  updateSettings: async (partial) => {
    const settings = await window.api.settings.update(partial)
    // Re-derive the displayed tree so toggling Hide patient names applies at once.
    set((state) => settingsPatch(state, settings))
  },
  addSourceFolder: async () => {
    let result: Awaited<ReturnType<typeof window.api.settings.addSourceFolder>>
    try {
      result = await window.api.settings.addSourceFolder()
    } catch (err) {
      get().showToast(cleanIpcError(err) || 'Could not add that folder.', 5000)
      return
    }
    set((state) => ({ settings: { ...state.settings, sourceFolders: result.sourceFolders } }))
    if (result.refused) {
      get().showToast(result.refused, 5000)
      return
    }
    if (result.added) await get().rescan(result.added)
  },
  removeSourceFolder: async (path) => {
    let removed: Awaited<ReturnType<typeof window.api.settings.removeSourceFolder>>
    try {
      removed = await window.api.settings.removeSourceFolder(path)
    } catch (err) {
      get().showToast(cleanIpcError(err) || 'Could not remove that source folder.', 5000)
      return
    }
    set((state) => ({ settings: { ...state.settings, sourceFolders: removed.sourceFolders } }))
    const unreadable = get().scanStatus.unreadable.includes(path)
    setScan((s) => forSources(s, removed.sourceFolders))
    if (removed.index < 0) return
    // Masked now, while the patient list still holds this source's patients (R4).
    const label = maskForDisplay(folderLabel(path))
    await get().loadPatients().catch((err: unknown) => get().showToast(cleanIpcError(err) || 'Could not reload the patient list.'))
    // Its patient is not left selected: Bookmarks would offer to bookmark someone no longer listed (N123).
    const deselected = get().selectedPatientId
    if (deselected && !get().rawPatients.some((p) => p.id === deselected)) set({ selectedPatientId: null })
    get().showUndoToast(`Removed source "${label}". Its files are not deleted.`, () => {
      void (async () => {
        try {
          const sourceFolders = await window.api.settings.restoreSourceFolder(path, removed.index)
          set((state) => ({ settings: { ...state.settings, sourceFolders } }))
          if (unreadable) setScan((s) => scanRead(s, path, [path]))
          await reloadAfter('The source folder is back')
          if (deselected && get().selectedPatientId === null && get().rawPatients.some((p) => p.id === deselected)) set({ selectedPatientId: deselected })
        } catch (err) {
          get().showToast(cleanIpcError(err) || 'Could not put the source folder back.', 5000)
        }
      })()
    })
  },

  converterForm: INITIAL_CONVERTER_FORM,
  setConverterForm: (patch) => set((state) => ({ converterForm: { ...state.converterForm, ...(typeof patch === 'function' ? patch(state.converterForm) : patch) } })),

  searchOpen: false,
  openSearch: () => set({ searchOpen: true }),
  closeSearch: () => set({ searchOpen: false }),

  importOpen: false,
  importInitialFolder: null,
  openImport: (initialFolder) => set({ importOpen: true, importInitialFolder: initialFolder ?? null }),
  closeImport: () => set({ importOpen: false, importInitialFolder: null }),

  exportOpen: false,
  exportInitialPlaylistId: null,
  openExport: (initialPlaylistId) => set({ exportOpen: true, exportInitialPlaylistId: initialPlaylistId ?? null }),
  closeExport: () => set({ exportOpen: false, exportInitialPlaylistId: null }),

  relinkTarget: null,
  openRelink: (target) => set({ relinkTarget: target }),
  closeRelink: () => set({ relinkTarget: null }),

  patients: [],
  rawPatients: [],
  patientNames: [],
  scanStatus: NO_SCANS,
  scanning: false,
  scanError: null,
  thumbVersion: 0,
  refreshAfterLibrarySave: async (opts) => {
    if (opts?.bustThumbs) set((s) => ({ thumbVersion: s.thumbVersion + 1 }))
    // Independent: one failing must not skip the other. A stale view is
    // acceptable (the save itself succeeded), but leave a local trace.
    await get()
      .loadPatients()
      .catch((err: unknown) => console.warn('[library] refresh after save failed:', err))
    // Playlist contents and counts can change too (captures added during Play all, or undone), and a save
    // onto a missing recording's file brings its bookmark and notes back.
    await refreshAfterMissing()
  },
  libraryReadFailed: false,
  loadPatients: loadPatientTree,
  setStudyType: async (recordingId, studyType) => {
    await window.api.library.setStudyType(recordingId, studyType)
    set((s) => ({
      selectedRecording: withStudyType(s.selectedRecording, recordingId, studyType),
      compareRecording: withStudyType(s.compareRecording, recordingId, studyType),
      playQueue: s.playQueue && { ...s.playQueue, items: s.playQueue.items.map((r) => withStudyType(r, recordingId, studyType)) }
    }))
    await reloadAfter('The study type is saved')
  },
  rescan: async (source) => {
    setScan(scanStarted)
    try {
      const result = await window.api.library.scan(source)
      // M5: an unplugged drive doesn't stop the other sources; say which could not be read.
      setScan((s) => forSources(scanRead(s, source, result.unreadableSources), get().settings.sourceFolders))
      // The scan only adds: the same pass takes missing files off. A failed check leaves them listed.
      const missing = await findMissing().catch((err: unknown) => {
        console.warn('[library] check for missing files failed:', err)
        return null
      })
      await reloadAfter('Scanned')
      // Also when the check reports no change: the scan itself may have brought a missing file back.
      await refreshAfterMissing()
      if (missing) askAboutMissing(missing.ask)
    } catch (err) {
      setScan((s) => ({ ...s, failed: cleanIpcError(err) || 'The scan failed.' }))
    } finally {
      setScan(scanEnded)
    }
  },
  checkMissing: async () => {
    // A rescan does its own; an open question is answered first.
    if (get().scanning || missingChecks > 0 || get().missingPrompt) return
    try {
      const { changed, ask } = await findMissing()
      if (changed) {
        await get()
          .loadPatients()
          .catch((err: unknown) => console.warn('[library] refresh after the missing-files check failed:', err))
        await refreshAfterMissing()
      }
      askAboutMissing(ask)
    } catch (err) {
      console.warn('[library] check for missing files failed:', err)
    }
  },
  missingPrompt: null,
  missingVersion: 0,
  resolveMissing: async (choice) => {
    const prompt = get().missingPrompt
    if (!prompt || answeringMissing) return
    answeringMissing = true
    const ids = { recordingIds: prompt.recordings.map((r) => r.id), patientIds: prompt.patients.map((p) => p.id) }
    try {
      if (choice === 'keep') await window.api.library.keepMissing(ids)
      else {
        const { skipped } = await window.api.library.deleteMissing(ids, openRecordingIds())
        if (skipped > 0) {
          get().showToast(`${skipped === 1 ? 'One was' : `${skipped} were`} not deleted: back on the disk, open in the player, or not possible to check just now.`, 6000)
        }
      }
      // Taken down before the patients reload: a deleted patient's name could no longer be masked in it.
      set({ missingPrompt: null })
      await reloadAfter(choice === 'keep' ? 'Kept' : 'Deleted')
      await refreshAfterMissing()
    } catch (err) {
      get().showToast(cleanIpcError(err) || (choice === 'keep' ? 'Could not save that choice.' : 'Could not delete the missing recordings.'), 5000)
    } finally {
      answeringMissing = false
      set({ missingPrompt: null })
    }
  },

  query: '',
  setQuery: (query) => set(searchTyped(query)),
  onlyPatientId: null,
  sourceFilter: null,
  setSourceFilter: (sourceFilter) => set({ sourceFilter }),

  panelOpen: true,
  sideTab: 'search',
  togglePanel: (tab) =>
    set((state) => (state.sideTab === tab && state.panelOpen ? { panelOpen: false } : { panelOpen: true, sideTab: tab })),
  showSidePanel: (tab) => set({ panelOpen: true, sideTab: tab }),

  selectedPatientId: null,
  fileKindFilter: 'all',
  fileStudyFilter: 'all',
  setFileKindFilter: (fileKindFilter) => set({ fileKindFilter }),
  setFileStudyFilter: (fileStudyFilter) => set({ fileStudyFilter }),
  selectedRecording: null,
  selectionSeq: 0,
  repeat: false,
  repeatBeforeCompare: false,
  toggleRepeat: () => set((state) => ({ repeat: !state.repeat })),
  selectRecording: (recording, patientId, onSelected, opts) => {
    // Guide §7 (A-31): opening the recording already on the compare right side swaps the sides.
    const { compareOpen, compareRecording, selectedRecording } = get()
    if (reopensRightSide({ compareOpen, compareRecordingId: compareRecording?.id ?? null, selectedRecordingId: selectedRecording?.id ?? null }, recording.id, swapping)) {
      swapSides(onSelected)
      return
    }
    // Read now: `swapping` is only set during the synchronous call.
    const isSwap = swapping
    const playAllStep = !!opts?.playAllStep
    const doSelect = (): void => {
      // One update (F52): nothing between them sees a half-made selection (during Swap, both sides on one recording).
      set((state) => {
        const previousId = state.selectedRecording?.id ?? null
        const pending = state.seekRequest
        return {
          selectionSeq: state.selectionSeq + 1,
          // A new file on the left starts linked playback level again (Swap sets its own offset).
          compareOffset: offsetAfterLeftSelect(state.compareOffset, previousId, recording.id, isSwap),
          // A jump queued for some other recording must not fire later, out of the blue.
          seekRequest: pending && pending.recordingId !== recording.id ? null : pending,
          resumeSeek: null,
          // Guide §12 (F50): opening another recording stops Play all; its own steps don't.
          playQueue: selectionStopsPlayAll({ playAllStep, swapping: isSwap, currentId: previousId, nextId: recording.id }) ? null : state.playQueue,
          selectedRecording: recording,
          selectedPatientId: patientId,
          currentFrame: 0,
          annotation: null,
          drawingsUnreadFor: null,
          playCarry: null
        }
      })
      onSelected?.()
      void get().loadPlayback(recording.id)
      void get().loadVideoNotes(recording.id)
      void get().loadAnnotation(recording.id)
      const nextRecent = [recording.id, ...get().recentRecordingIds.filter((id) => id !== recording.id)].slice(0, 8)
      set({ recentRecordingIds: nextRecent })
      saveRecentRecordingIds(nextRecent)
    }
    const current = get().selectedRecording
    const guard = get().navigationGuard
    // Swap carries both sides' drawings over, so it never asks to leave them.
    if (leaveGuardApplies({ swapping, hasGuard: !!guard, currentId: current?.id ?? null, nextId: recording.id }) && guard!(doSelect)) return
    doSelect()
  },
  navigationGuard: null,
  setNavigationGuard: (guard) => set({ navigationGuard: guard }),
  recentRecordingIds: loadRecentRecordingIds(),

  playbackPath: null,
  playbackLoading: false,
  playbackError: null,
  loadPlayback: async (recordingId) => {
    // Only the newest request may touch playback state: an older one finishing (or failing) late
    // must not clear the spinner, or show its path/error, while a newer recording is still preparing.
    const token = playbackRequests.begin()
    const answer = (rest: { path?: string; error?: string }): void => {
      const patch = playbackAnswerPatch({ latest: playbackRequests.isLatest(token), stillSelected: get().selectedRecording?.id === recordingId, ...rest })
      if (patch) set(patch)
    }
    set({ playbackLoading: true, playbackPath: null, playbackError: null })
    try {
      if (get().selectedRecording?.kind === 'image') {
        set({ playbackPath: get().selectedRecording!.filePath })
        return
      }
      const result = await window.api.playback.ensurePlayable(recordingId, hevcSupported())
      answer({ path: result.path })
    } catch (err) {
      answer({ error: cleanIpcError(err) || 'Unknown error.' })
    } finally {
      // Only the newest request's end clears the spinner.
      if (playbackRequests.isLatest(token)) set({ playbackLoading: false })
    }
  },

  annotation: null,
  drawingsUnreadFor: null,
  loadAnnotation: async (recordingId) => {
    // F53: only the newest read may write (A -> B -> A, or a re-read after an in-place save).
    const token = annotationRequests.begin()
    if (get().selectedRecording?.kind !== 'image') {
      set({ annotation: null })
      return
    }
    const read = await window.api.annotations.get(recordingId).then(
      (found) => ({ ok: true as const, annotation: found }),
      () => ({ ok: false as const })
    )
    // Same staleness guard as loadPlayback: drop a late response for a recording that's no longer selected.
    const wanted = annotationRequests.isLatest(token) && get().selectedRecording?.id === recordingId
    const annotation = annotationAfterLoad(get().annotation, recordingId, read, wanted)
    if (annotation === undefined) return
    set({ annotation, drawingsUnreadFor: read.ok ? null : recordingId })
  },

  currentFrame: 0,
  setCurrentFrame: (frame) => set({ currentFrame: frame }),
  seekRequest: null,
  requestSeekToFrame: (frame, recordingId) => {
    const target = recordingId ?? get().selectedRecording?.id
    if (target === undefined) return
    set((s) => ({ seekRequest: { frame, recordingId: target, nonce: (s.seekRequest?.nonce ?? 0) + 1, at: Date.now() } }))
  },
  clearSeekRequest: () => set({ seekRequest: null }),
  goToPatient: (patientId) => {
    const patient = get().patients.find((p) => p.id === patientId)
    if (!patient) {
      get().showToast('This patient is no longer in the patient list.')
      return false
    }
    // Force the side panel open on Search (togglePanel would close it if already open there).
    set({ tab: 'player', panelOpen: true, sideTab: 'search', ...searchOpened(patient), selectedPatientId: patientId })
    return true
  },

  marks: [],
  loadMarks: async () => {
    const marks = await window.api.marks.list()
    set({ marks })
  },
  addMark: async (kind, refId, note) => {
    await window.api.marks.add(kind, refId, note)
    await get().loadMarks()
  },
  updateMark: async (id, note) => {
    await window.api.marks.update(id, note)
    await get().loadMarks()
  },
  removeMark: async (id) => {
    await window.api.marks.remove(id)
    await get().loadMarks()
  },

  videoNotes: [],
  loadVideoNotes: async (recordingId) => {
    // A late list for a recording that's no longer selected (or overtaken by a newer load) is dropped.
    const token = videoNoteRequests.begin()
    let videoNotes: VideoNote[] | null = null
    try {
      videoNotes = await window.api.videoNotes.list(recordingId)
    } catch (err) {
      console.error('Could not load video notes', err)
    }
    // A failed reload of the same recording keeps its list (the notes weren't deleted);
    // a failed load of another recording shows none rather than the previous recording's.
    const outcome = videoNotesAfterLoad({
      latest: videoNoteRequests.isLatest(token),
      stillSelected: get().selectedRecording?.id === recordingId,
      loaded: videoNotes,
      shownFor: videoNotesRecordingId,
      requestedFor: recordingId
    })
    if (outcome) {
      videoNotesRecordingId = recordingId
      set({ videoNotes: outcome.notes })
    }
  },
  addVideoNote: async (recordingId, frame, note) => {
    await window.api.videoNotes.add(recordingId, frame, note)
    await get().loadVideoNotes(recordingId)
  },
  updateVideoNote: async (id, note) => {
    await window.api.videoNotes.update(id, note)
    const recId = get().selectedRecording?.id
    if (recId) await get().loadVideoNotes(recId)
  },
  moveVideoNote: async (id, frame) => {
    await window.api.videoNotes.setFrame(id, frame)
    const recId = get().selectedRecording?.id
    if (recId) await get().loadVideoNotes(recId)
  },
  removeVideoNote: async (id) => {
    await window.api.videoNotes.remove(id)
    const recId = get().selectedRecording?.id
    if (recId) await get().loadVideoNotes(recId)
  },

  toast: null,
  showToast: (message, durationMs = 2500) => {
    // Each toast has its own id: an older timer must not dismiss the same text shown again later (E-82).
    const id = ++toastSeq
    message = maskForDisplay(message)
    set({ toast: message })
    setTimeout(() => {
      if (toastSeq === id && get().toast === message) set({ toast: null })
    }, durationMs)
  },

  undoToast: null,
  showUndoToast: (message, onUndo, durationMs = 6000, tone, key) => {
    const id = ++undoToastSeq
    set({ undoToast: { id, message: maskForDisplay(message), onUndo, tone, key } })
    setTimeout(() => {
      if (get().undoToast?.id === id) set({ undoToast: null })
    }, durationMs)
  },
  dismissUndoToast: () => set({ undoToast: null }),

  playlists: [],
  loadPlaylists: async () => {
    const playlists = await window.api.playlists.list()
    set({ playlists })
  },
  createPlaylist: async (name) => {
    const playlist = await window.api.playlists.create(name)
    // N107: it exists whether or not the list can be read again, so that failure is only reported.
    try {
      await get().loadPlaylists()
    } catch (err) {
      get().showToast(`The list of playlists could not be refreshed: ${cleanIpcError(err) || 'unknown error'}`, 5000)
    }
    return playlist
  },
  renamePlaylist: async (playlistId, name) => {
    await window.api.playlists.rename(playlistId, name)
    await get().loadPlaylists()
    if (get().activePlaylistId === playlistId) await get().refreshActivePlaylist()
  },
  removePlaylist: async (playlistId) => {
    const { reloadError } = await deletePlaylistThenReload({
      remove: () => window.api.playlists.remove(playlistId),
      takeOutOfView: () => {
        set((s) => ({ playlists: s.playlists.filter((p) => p.id !== playlistId) }))
        if (get().activePlaylistId === playlistId) set({ activePlaylistId: null, playlistDetail: null })
        const q = get().playQueue
        if (q && q.playlistId !== null && q.playlistId === playlistId) get().stopPlayAll()
      },
      reload: () => get().loadPlaylists()
    })
    return { reloadError }
  },
  tipsReplay: 0,
  replayTips: () => {
    set((s) => ({ tipsReplay: s.tipsReplay + 1, tab: 'player' }))
    get()
      .updateSettings({ firstRunTips: true })
      .catch((err: unknown) => get().showToast(cleanIpcError(err) || 'Could not save the setting.'))
  },
  deleteConfirm: null,
  requestDeletePlaylist: (playlistId) => {
    const name = get().playlists.find((p) => p.id === playlistId)?.name ?? get().playlistDetail?.name ?? ''
    set({ deleteConfirm: { playlistId, name } })
  },
  cancelDeletePlaylist: () => set({ deleteConfirm: null }),
  deletePlaylistWithUndo: async (playlistId) => {
    // Best-effort snapshot for Undo -- if this fails, fall back to a plain
    // (non-undoable) delete rather than blocking the deletion on it.
    const snapshot = await playlistCopy(window.api.playlists.getTree, playlistId)
    let reloadError: string | null
    try {
      reloadError = (await get().removePlaylist(playlistId)).reloadError
    } catch (err) {
      get().showToast(`Could not delete playlist: ${cleanIpcError(err)}`)
      return
    }
    if (reloadError) get().showToast(`${snapshot ? '' : 'Playlist deleted. '}The list of playlists could not be refreshed: ${reloadError}`, 5000)
    if (!snapshot) {
      if (!reloadError) get().showToast('Playlist deleted.')
      return
    }
    get().showUndoToast(`Deleted "${maskForDisplay(snapshot.name)}".`, () => {
      void get().restorePlaylistFromSnapshot(snapshot)
    })
  },
  restorePlaylistFromSnapshot: async (snapshot) => {
    let failures: string[]
    try {
      failures = (
        await restorePlaylistItems({
          create: () => window.api.playlists.create(snapshot.name),
          putBack: (playlistId) => window.api.playlists.restoreItems(playlistId, null, snapshot.items),
          reload: () => get().loadPlaylists(),
          open: (playlistId) => get().selectPlaylist(playlistId)
        })
      ).failures
    } catch (err) {
      get().showToast(`Could not restore "${maskForDisplay(snapshot.name)}": ${cleanIpcError(err)}`)
      return
    }
    get().showToast(maskForDisplay(restoreSummary(snapshot.name, failures)), failures.length > 0 ? 8000 : undefined)
  },

  activePlaylistId: null,
  playlistDetail: null,
  selectPlaylist: async (playlistId) => {
    set({ activePlaylistId: playlistId, playlistDetail: null })
    if (playlistId !== null) {
      try {
        await get().refreshActivePlaylist()
      } catch (err) {
        if (get().activePlaylistId === playlistId) get().showToast(cleanIpcError(err) || 'Could not open that playlist.')
        return
      }
      // F55: the user has already moved on to another playlist -- that one's badges stay until it is opened.
      if (get().activePlaylistId !== playlistId) return
      // One-time "seen" clear: this view still shows any NEW badges just
      // fetched above, but persist the clear now so the *next* time this
      // playlist is selected, they're gone -- never on a rescan.
      window.api.playlists.clearNewBadges(playlistId).catch((err: unknown) => get().showToast(cleanIpcError(err) || 'Could not clear the NEW badges.'))
    }
  },
  refreshActivePlaylist: async () => {
    const id = get().activePlaylistId
    if (id === null) return
    const playlistDetail = await window.api.playlists.getTree(id)
    // A quicker switch to another playlist must not be overwritten by this slower answer (A-64).
    if (get().activePlaylistId !== id) return
    set({ playlistDetail })
    await get().loadPlaylists()
  },

  addRecordingToPlaylist: async (playlistId, recordingId, parentGroupId) => {
    await window.api.playlists.addRecording(playlistId, recordingId, parentGroupId)
    if (get().activePlaylistId === playlistId) await get().refreshActivePlaylist()
    else await get().loadPlaylists()
  },
  addGroup: async (playlistId, parentGroupId, name) => {
    const node = await window.api.playlists.addGroup(playlistId, parentGroupId, name)
    await get().refreshActivePlaylist()
    return node
  },
  renameItem: async (itemId, name) => {
    await window.api.playlists.renameItem(itemId, name)
    await get().refreshActivePlaylist()
  },
  removeItem: async (itemId) => {
    await window.api.playlists.removeItem(itemId)
    await get().refreshActivePlaylist()
  },
  moveItem: async (itemId, direction) => {
    await window.api.playlists.moveItem(itemId, direction)
    await get().refreshActivePlaylist()
  },
  moveItemToGroup: async (itemId, newParentGroupId, beforeItemId) => {
    await window.api.playlists.moveItemToGroup(itemId, newParentGroupId, beforeItemId)
    await get().refreshActivePlaylist()
  },
  rescanLinkedFolder: async (itemId) => {
    const result = await window.api.playlists.rescanLinkedFolder(itemId)
    await get().refreshActivePlaylist()
    get().showToast(describeRescan(result))
  },
  addCurrentRecordingToActivePlaylist: async () => {
    if (addingToPlaylist) return
    addingToPlaylist = true
    try {
      await addSelectedToPlaylist()
    } finally {
      addingToPlaylist = false
    }
  },

  playQueue: null,
  playCarry: null,
  setPlayCarry: (playCarry) => set({ playCarry }),
  startPlayAll: async (playlistId) => {
    const detail = await window.api.playlists.getTree(playlistId)
    const items = flattenRecordings(detail.items)
    if (items.length === 0) {
      get().showToast('This playlist is empty.')
      return
    }
    set({ tab: 'player' })
    // F52: Play all starts only if the switch happens -- a Cancel on the leave prompt starts nothing.
    startOutsideCompare(() =>
      get().selectRecording(
        items[0],
        patientIdForRecording(get().patients, items[0]),
        // N79: Repeat would keep it on the first video.
        () => set({ playQueue: { playlistId, playlistName: detail.name, items, index: 0 }, repeat: false, playCarry: playOnceLoaded(items[0].id) }),
        { playAllStep: true }
      )
    )
  },
  // A file still loading must not start once Play all has been stopped.
  stopPlayAll: () => set({ playQueue: null, playCarry: null }),
  startDropPlay: (recordings, label) => {
    const start = dropPlayStart(recordings, label, dropQueueSeq + 1)
    if (start.kind === 'none') return
    set({ tab: 'player' })
    const { first } = start
    if (start.kind === 'loop') {
      // D1: one file opens and loops, with no bar -- even when it is the recording already on screen.
      get().selectRecording(first, patientIdForRecording(get().patients, first), () => set({ repeat: true, playQueue: null, playCarry: playOnceLoaded(first.id) }))
      return
    }
    dropQueueSeq++
    startOutsideCompare(() =>
      get().selectRecording(first, patientIdForRecording(get().patients, first), () => set({ playQueue: start.queue, repeat: false, playCarry: playOnceLoaded(first.id) }), { playAllStep: true })
    )
  },
  reloadPlayQueue: async () => {
    const q = get().playQueue
    // A drop's queue has no playlist to re-read.
    if (!q || q.playlistId === null) return
    const detail = await window.api.playlists.getTree(q.playlistId)
    const latest = get().playQueue
    if (!latest || latest.playlistId !== q.playlistId) return
    const items = flattenRecordings(detail.items)
    set({ playQueue: items.length ? { ...latest, items, index: queueIndexAfterReload(latest.items, latest.index, items) } : null })
  },
  removeFromPlayQueue: (recordingId) => {
    const q = get().playQueue
    if (!q) return
    if (!q.items.some((r) => r.id === recordingId)) return
    // The file is gone, so every occurrence of it goes (F51).
    const next = queueAfterRemoveAll(q.items, q.index, recordingId)
    set({ playQueue: next ? { ...q, ...next } : null })
  },
  markQueueSkipped: (recordingId) => {
    const q = get().playQueue
    if (!q) return 0
    const skippedIds = [...new Set([...(q.skippedIds ?? []), recordingId])]
    set({ playQueue: { ...q, skippedIds } })
    return skippedIds.length
  },
  playQueueNext: (onSelected) => {
    const q = get().playQueue
    if (!q) return
    if (q.index + 1 >= q.items.length) {
      set({ playQueue: null })
      return
    }
    stepPlayQueue(q, q.index + 1, onSelected)
  },
  playQueuePrev: (onSelected) => {
    const q = get().playQueue
    if (!q || q.index === 0) return
    stepPlayQueue(q, q.index - 1, onSelected)
  },
  playQueueRandom: (onSelected) => {
    const q = get().playQueue
    if (!q) return
    if (q.items.length <= 1) {
      set({ playQueue: null })
      return
    }
    let index = q.index
    do {
      index = Math.floor(Math.random() * q.items.length)
    } while (index === q.index)
    stepPlayQueue(q, index, onSelected)
  },

  compareOpen: false,
  compareRecording: null,
  compareLoadSeq: 0,
  compareLoadFailed: false,
  compareLinked: true,
  compareActivePane: 0,
  toggleCompare: () => {
    const state = get()
    if (state.compareOpen) {
      guardRightDrawings(closeCompareNow)
      return
    }
    if (!state.selectedRecording) {
      state.showToast('Open a recording first; it goes on the left.')
      return
    }
    set({ compareChooser: { target: 'open' } })
  },
  dropCompareRecording: (recordingId) => {
    if (get().compareRecording?.id === recordingId) closeCompareNow()
  },
  compareChooser: null,
  openCompareChooser: (target) => set({ compareChooser: { target } }),
  closeCompareChooser: () => {
    set({ compareChooser: null })
    // Cancelled before compare opened: nothing borrowed was shown, so it's all released silently.
    if (!get().compareOpen) void settleCompareBorrows()
  },
  chooseCompareRecording: (recording) => {
    const current = get().compareRecording
    const apply = (): void =>
      set((state) => ({
        compareRecording: recording,
        compareLoadSeq: state.compareLoadSeq + (rightReloads(state.compareRecording, recording, state.compareLoadFailed) ? 1 : 0),
        compareOffset: offsetAfterRightSelect(state.compareOffset, state.compareRecording?.id ?? null, recording.id),
        compareOpen: true,
        compareChooser: null,
        compareShownIds: markShown(state.compareShownIds, recording.id),
        // Guide §12 (F50): opening Compare stops Play all.
        playQueue: null,
        ...repeatOnCompareOpen(state.compareOpen, state.repeat, state.repeatBeforeCompare)
      }))
    if (current && current.id !== recording.id) guardRightDrawings(apply)
    else apply()
  },
  swapCompare: () => swapSides(),
  compareRightUnsaved: 0,
  compareStartTime: null,
  compareOffset: 0,
  compareDiscardPrompt: null,
  resolveCompareDiscard: (discard) => {
    const prompt = get().compareDiscardPrompt
    set({ compareDiscardPrompt: null })
    if (discard && prompt) prompt.proceed()
  },
  toggleCompareLink: (times) => {
    set((state) => ({
      compareLinked: !state.compareLinked,
      compareOffset: offsetAfterLinkToggle(state.compareLinked, state.compareOffset, times)
    }))
    get().showToast(get().compareLinked ? 'Panes linked.' : 'Panes unlinked.')
  },
  setCompareActivePane: (pane) => set({ compareActivePane: pane }),
  compareBorrowed: [],
  compareShownIds: [],
  addCompareBorrowed: (borrowed) => {
    if (borrowed.length === 0) return
    const state = get()
    if (!state.compareOpen && !state.compareChooser) {
      // The add finished after compare and its chooser were closed: never shown, so release it now.
      void releaseQuietly(borrowed.map((b) => b.recordingId))
      return
    }
    const known = new Set(state.compareBorrowed.map((b) => b.recordingId))
    set({ compareBorrowed: [...state.compareBorrowed, ...borrowed.filter((b) => !known.has(b.recordingId))] })
  },
  compareKeepPrompt: null,
  resolveCompareKeep: async (decision) => {
    const prompt = get().compareKeepPrompt
    if (!prompt) return true
    const { answered, messages } = await carryOutKeepDecision(
      prompt.items.map((i) => ({ recordingId: i.recording.id, visitCreated: i.visitCreated })),
      decision,
      {
        keep: (items) => window.api.library.keepBorrowed(items),
        addToPlaylist: (playlistId, recordingId) => window.api.playlists.addRecording(playlistId, recordingId, null),
        release: async (ids) => keptMessages((await window.api.library.releaseBorrowed(ids)).kept),
        errorText: cleanIpcError
      }
    )
    if (messages.length) get().showToast(messages.join(' '), 5000)
    if (!answered) return false
    // Files asked about meanwhile keep the question open.
    const done = new Set(prompt.items.map((i) => i.recording.id))
    const left = (get().compareKeepPrompt?.items ?? []).filter((i) => !done.has(i.recording.id))
    set({ compareKeepPrompt: left.length ? { items: left } : null })
    const refreshed = get().refreshAfterLibrarySave()
    // Closing doesn't wait for the lists, only for files of a later compare still to be asked about.
    if (proceedAfterKeep) {
      await borrowsSettled
      if (!get().compareKeepPrompt) closeAfterKeep()
    }
    await refreshed
    return true
  },
  settleBorrowsBeforeClose: (close) => {
    proceedAfterKeep = close
    // Also with a question already open: these files join it, and its answer closes the app.
    if (get().compareOpen) closeCompareNow()
    else {
      // The chooser goes too: closing may still be called off, and its files are released now.
      set({ compareChooser: null })
      void settleCompareBorrows()
    }
    void borrowsSettled.finally(() => {
      if (!get().compareKeepPrompt) closeAfterKeep()
    })
  },

  projectorOpen: false,
  projectorBlank: false,
  toggleProjector: () => {
    const { projectorOpen, selectedRecording, setProjectorOpen } = get()
    // Explicit open / close (A-68), never a blind toggle.
    const action = projectorToggle(projectorOpen, !!selectedRecording)
    if (action === 'close') {
      window.api.projector.close()
      setProjectorOpen(false)
    } else if (action === 'open' && selectedRecording) {
      // F54: lit only once the window really opened; a failure says so instead of showing it as on.
      window.api.projector.open(selectedRecording.id).then(
        (opened) => setProjectorOpen(opened),
        (err: unknown) => {
          setProjectorOpen(false)
          get().showToast(cleanIpcError(err) || 'Could not open the projector window.')
        }
      )
    }
  },
  toggleProjectorBlank: () => {
    const next = blankToggle(get().projectorOpen, get().projectorBlank)
    if (next === null) return
    set({ projectorBlank: next })
    window.api.projector.setBlank(next)
  },
  setProjectorOpen: (open) => {
    if (!open) projectorMemory.forget()
    set(projectorOpenPatch(open))
  },

  resumePrompt: null,
  checkResumePrompt: () => {
    const { settings, patients } = get()
    const offer = resumeOffer(settings)
    if (!offer) return
    const show = (recording: Recording): void =>
      set({ resumePrompt: { recording, patientId: patientIdForRecording(patients, recording), positionSeconds: offer.positionSeconds } })
    const listed = findRecordingById(patients, offer.recordingId)
    if (listed) {
      show(listed)
      return
    }
    // A video of a linked folder belongs to no patient (N81).
    void Promise.all([window.api.library.getRecording(offer.recordingId), window.api.library.shownRecordingIds([offer.recordingId])])
      .then(([recording, shown]) => {
        if (recording && shown.length > 0 && !get().selectedRecording) show(recording)
      })
      .catch((err: unknown) => console.warn('[resume] could not look up the last recording:', err))
  },
  dismissResumePrompt: () => {
    set({ resumePrompt: null })
    lastSavedResume = null
    window.api.settings.setResume(null, 0).catch((err: unknown) => get().showToast(cleanIpcError(err) || 'Could not clear the resume position.'))
  },
  applyResumePrompt: () => {
    const prompt = get().resumePrompt
    if (!prompt) return
    // Tied to the recording: a cancelled navigation or a picture must not leak it onto the next video (A-63).
    set({ resumePrompt: null })
    // Set only once it really opens: after Cancel, opening it later must not jump (N81).
    get().selectRecording(prompt.recording, prompt.patientId, () => set({ resumeSeek: resumeSeekFor(prompt.recording, prompt.positionSeconds) }))
  },

  resumeSeek: null,
  consumeResumeSeek: (recordingId) => {
    const pending = get().resumeSeek
    if (!pending) return null
    if (pending.recordingId !== recordingId) return null
    set({ resumeSeek: null })
    return pending.seconds
  },
  saveResumePoint: (recordingId, positionSeconds) => {
    if (!get().settings.rememberPosition) return
    const next = { recordingId, positionSeconds }
    if (!shouldSaveResume(lastSavedResume, next)) return
    lastSavedResume = next
    window.api.settings.setResume(recordingId, positionSeconds).catch((err: unknown) => {
      // Not saved: the next turn tries again.
      if (lastSavedResume === next) lastSavedResume = null
      get().showToast(cleanIpcError(err) || 'Could not save the resume position.')
    })
  }
}))

// A missing recording's work shows only while it is open (guide §1), so main always knows what is open, and
// closing such a recording hides its work everywhere. Its row is left for a later check.
useAppStore.subscribe((now, before) => {
  if (now.selectedRecording?.id === before.selectedRecording?.id && now.compareRecording?.id === before.compareRecording?.id) return
  window.api.library
    .setOpenRecordings(openRecordingIds())
    .then((changed) => (changed ? refreshAfterMissing() : undefined))
    .catch((err: unknown) => console.warn('[library] could not report the open recordings:', err))
})

/** P is still adding: a quick second press would not see the first copy yet, and add another (N90). */
let addingToPlaylist = false

async function addSelectedToPlaylist(): Promise<void> {
  const recording = useAppStore.getState().selectedRecording
  const playlistId = useAppStore.getState().activePlaylistId
  if (!recording || playlistId === null) {
    useAppStore.getState().showToast('Pick a playlist in the Lists tab first.')
    return
  }
  // F84: a second press doesn't quietly add a second copy.
  const detail = await window.api.playlists.getTree(playlistId)
  if (flattenRecordings(detail.items).some((r) => r.id === recording.id)) {
    useAppStore.getState().showToast('Already in this playlist.')
    return
  }
  await useAppStore.getState().addRecordingToPlaylist(playlistId, recording.id, null)
  useAppStore.getState().showToast(`Added to playlist.`)
}
