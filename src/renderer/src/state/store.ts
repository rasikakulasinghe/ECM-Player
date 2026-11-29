import { create } from 'zustand'
import type {
  Annotation,
  AppSettings,
  AppSettingsUpdate,
  Mark,
  PatientTreeNode,
  PlaylistDetail,
  PlaylistItemNode,
  PlaylistSummary,
  Recording,
  VideoNote
} from '@shared/types'

export type Tab = 'player' | 'playlists' | 'converter'
export type SideTab = 'search' | 'bookmarks' | 'notes' | 'lists'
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

const DEFAULT_SETTINGS: AppSettings = {
  rootFolder: null,
  lastRecordingId: null,
  lastPositionSeconds: null,
  textSize: 'medium',
  fileListPosition: 'right',
  hidePatientNames: false,
  alwaysSaveCaptures: true,
  firstRunTips: true,
  playAllPictureDurationSeconds: 5,
  afterVideoEndsMode: 'stop',
  playbackSpeed: 1,
  wheelStepFramesEnabled: true,
  rememberPosition: true,
  recentExportFolders: [],
  recentImportFolders: [],
  importedPackages: [],
  rememberLastExportFolder: true
}

export function flattenRecordings(items: PlaylistItemNode[]): Recording[] {
  const out: Recording[] = []
  for (const item of items) {
    if (item.kind === 'recording' && item.recording) out.push(item.recording)
    else out.push(...flattenRecordings(item.children))
  }
  return out
}

function patientIdForRecording(patients: PatientTreeNode[], recording: Recording): string | null {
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

interface PlayQueue {
  playlistId: number
  playlistName: string
  items: Recording[]
  index: number
}

// Identifies a given `undoToast` independent of its text, so two toasts
// with identical wording (e.g. deleting two same-named playlists within the
// 6s window) can't dismiss each other's timer early via string equality.
let undoToastSeq = 0

interface RestoreActions {
  addGroup: (playlistId: number, parentGroupId: number | null, name: string) => Promise<PlaylistItemNode>
  addLinkedFolder: (playlistId: number, parentGroupId: number | null, folderPath?: string) => Promise<void>
  addRecordingToPlaylist: (playlistId: number, recordingId: number, parentGroupId: number | null) => Promise<void>
}

/**
 * Recreates a `PlaylistDetail` snapshot's item tree under `playlistId`,
 * depth-first in original position order, using only the existing
 * create/add store actions (no bulk-restore IPC path). A `linked_folder`
 * item is restored by re-linking its `folderPath` -- that rescans disk and
 * recreates any nested auto-discovered subfolders itself, so its `children`
 * are never walked directly. Best-effort: a failure on one item is recorded
 * in `failures` and the rest still get a chance.
 */
async function restorePlaylistItems(
  items: PlaylistItemNode[],
  playlistId: number,
  parentGroupId: number | null,
  actions: RestoreActions,
  failures: string[]
): Promise<void> {
  const sorted = [...items].sort((a, b) => a.position - b.position)
  for (const item of sorted) {
    try {
      if (item.kind === 'recording') {
        if (item.recording) await actions.addRecordingToPlaylist(playlistId, item.recording.id, parentGroupId)
        else failures.push(`Skipped a recording item (id ${item.id}) -- its recording no longer exists.`)
      } else if (item.kind === 'group') {
        const group = await actions.addGroup(playlistId, parentGroupId, item.name ?? 'Group')
        await restorePlaylistItems(item.children, playlistId, group.id, actions, failures)
      } else if (item.kind === 'linked_folder' && item.folderPath) {
        await actions.addLinkedFolder(playlistId, parentGroupId, item.folderPath)
      } else {
        failures.push(`Skipped a linked folder item (id ${item.id}) -- it has no folder path.`)
      }
    } catch (err) {
      failures.push((err as Error).message)
    }
  }
}

interface AppState {
  tab: Tab
  setTab: (tab: Tab) => void

  settings: AppSettings
  settingsOpen: boolean
  settingsSection: SettingsSection
  openSettings: (section?: SettingsSection) => void
  closeSettings: () => void
  setSettingsSection: (section: SettingsSection) => void
  loadSettings: () => Promise<void>
  updateSettings: (partial: AppSettingsUpdate) => Promise<void>
  chooseRootFolder: () => Promise<void>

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

  patients: PatientTreeNode[]
  scanning: boolean
  scanError: string | null
  loadPatients: () => Promise<void>
  rescan: () => Promise<void>

  query: string
  setQuery: (query: string) => void

  panelOpen: boolean
  sideTab: SideTab
  togglePanel: (tab: SideTab) => void

  selectedPatientId: string | null
  selectedRecording: Recording | null
  selectRecording: (recording: Recording, patientId: string | null) => void
  /** Most-recently-opened recording ids, newest first -- backs the Search-everything modal's empty state. */
  recentRecordingIds: number[]

  playbackPath: string | null
  playbackLoading: boolean
  loadPlayback: (recordingId: number) => Promise<void>

  /** Saved drawing annotation for the selected picture (null for videos or un-annotated pictures). */
  annotation: Annotation | null
  loadAnnotation: (recordingId: number) => Promise<void>

  currentFrame: number
  setCurrentFrame: (frame: number) => void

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

  toast: string | null
  showToast: (message: string) => void

  /** A toast with an "Undo" action, auto-dismissed after `durationMs` unless clicked first. `id` (not `message`) is what identifies a given toast, so two toasts with identical text (e.g. deleting two same-named playlists within the window) can't dismiss each other early. */
  undoToast: { id: number; message: string; onUndo: () => void } | null
  showUndoToast: (message: string, onUndo: () => void, durationMs?: number) => void
  dismissUndoToast: () => void

  playlists: PlaylistSummary[]
  loadPlaylists: () => Promise<void>
  createPlaylist: (name: string) => Promise<PlaylistSummary>
  renamePlaylist: (playlistId: number, name: string) => Promise<void>
  removePlaylist: (playlistId: number) => Promise<void>
  /** Deletes a playlist immediately, then offers a 6s "Undo" toast that recreates it (best-effort) from a pre-delete snapshot. */
  deletePlaylistWithUndo: (playlistId: number) => Promise<void>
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
  moveItemToGroup: (itemId: number, newParentGroupId: number) => Promise<void>
  /** With an explicit `folderPath` (e.g. Undo restoration), skips the native folder picker. */
  addLinkedFolder: (playlistId: number, parentGroupId: number | null, folderPath?: string) => Promise<void>
  rescanLinkedFolder: (itemId: number) => Promise<void>
  addCurrentRecordingToActivePlaylist: () => Promise<void>

  playQueue: PlayQueue | null
  startPlayAll: (playlistId: number) => Promise<void>
  stopPlayAll: () => void
  playQueueNext: () => void
  playQueuePrev: () => void
  playQueueRandom: () => void

  compareOpen: boolean
  compareRecording: Recording | null
  compareLinked: boolean
  compareActivePane: 0 | 1
  toggleCompare: () => void
  setCompareRecording: (recording: Recording | null) => void
  toggleCompareLink: () => void
  setCompareActivePane: (pane: 0 | 1) => void

  resumePrompt: { recording: Recording; patientId: string | null; positionSeconds: number } | null
  checkResumePrompt: () => void
  dismissResumePrompt: () => void
  applyResumePrompt: () => void

  resumeSeekSeconds: number | null
  consumeResumeSeek: () => number | null
  saveResumePoint: (recordingId: number, positionSeconds: number) => void
}

export const useAppStore = create<AppState>((set, get) => ({
  tab: 'player',
  setTab: (tab) => set({ tab }),

  settings: DEFAULT_SETTINGS,
  settingsOpen: false,
  settingsSection: 'general',
  openSettings: (section) => set((state) => ({ settingsOpen: true, settingsSection: section ?? state.settingsSection })),
  closeSettings: () => set({ settingsOpen: false }),
  setSettingsSection: (section) => set({ settingsSection: section }),
  loadSettings: async () => {
    const settings = await window.api.settings.get()
    set({ settings })
  },
  updateSettings: async (partial) => {
    const settings = await window.api.settings.update(partial)
    set({ settings })
  },
  chooseRootFolder: async () => {
    const folder = await window.api.settings.selectRootFolder()
    if (folder) {
      set((state) => ({ settings: { ...state.settings, rootFolder: folder } }))
      await get().rescan()
    }
  },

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
  scanning: false,
  scanError: null,
  loadPatients: async () => {
    const patients = await window.api.library.getPatientTree()
    set({ patients })
  },
  rescan: async () => {
    set({ scanning: true, scanError: null })
    try {
      await window.api.library.scan()
      await get().loadPatients()
    } catch (err) {
      set({ scanError: (err as Error).message })
    } finally {
      set({ scanning: false })
    }
  },

  query: '',
  setQuery: (query) => set({ query }),

  panelOpen: true,
  sideTab: 'search',
  togglePanel: (tab) =>
    set((state) => (state.sideTab === tab && state.panelOpen ? { panelOpen: false } : { panelOpen: true, sideTab: tab })),

  selectedPatientId: null,
  selectedRecording: null,
  selectRecording: (recording, patientId) => {
    set({ selectedRecording: recording, selectedPatientId: patientId, currentFrame: 0, annotation: null })
    void get().loadPlayback(recording.id)
    void get().loadVideoNotes(recording.id)
    void get().loadAnnotation(recording.id)
    const nextRecent = [recording.id, ...get().recentRecordingIds.filter((id) => id !== recording.id)].slice(0, 8)
    set({ recentRecordingIds: nextRecent })
    saveRecentRecordingIds(nextRecent)
  },
  recentRecordingIds: loadRecentRecordingIds(),

  playbackPath: null,
  playbackLoading: false,
  loadPlayback: async (recordingId) => {
    set({ playbackLoading: true, playbackPath: null })
    try {
      if (get().selectedRecording?.kind === 'image') {
        set({ playbackPath: get().selectedRecording!.filePath })
        return
      }
      const result = await window.api.playback.ensurePlayable(recordingId)
      if (get().selectedRecording?.id === recordingId) {
        set({ playbackPath: result.path })
      }
    } finally {
      set({ playbackLoading: false })
    }
  },

  annotation: null,
  loadAnnotation: async (recordingId) => {
    if (get().selectedRecording?.kind !== 'image') {
      set({ annotation: null })
      return
    }
    let annotation: Annotation | null = null
    try {
      annotation = await window.api.annotations.get(recordingId)
    } catch {
      // No saved annotation available -- the picture just isn't re-editable.
    }
    // Same staleness guard as loadPlayback: drop a late response for a recording that's no longer selected.
    if (get().selectedRecording?.id === recordingId) {
      set({ annotation })
    }
  },

  currentFrame: 0,
  setCurrentFrame: (frame) => set({ currentFrame: frame }),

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
    const videoNotes = await window.api.videoNotes.list(recordingId)
    set({ videoNotes })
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
  removeVideoNote: async (id) => {
    await window.api.videoNotes.remove(id)
    const recId = get().selectedRecording?.id
    if (recId) await get().loadVideoNotes(recId)
  },

  toast: null,
  showToast: (message) => {
    set({ toast: message })
    setTimeout(() => {
      if (get().toast === message) set({ toast: null })
    }, 2500)
  },

  undoToast: null,
  showUndoToast: (message, onUndo, durationMs = 6000) => {
    const id = ++undoToastSeq
    set({ undoToast: { id, message, onUndo } })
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
    await get().loadPlaylists()
    return playlist
  },
  renamePlaylist: async (playlistId, name) => {
    await window.api.playlists.rename(playlistId, name)
    await get().loadPlaylists()
    if (get().activePlaylistId === playlistId) await get().refreshActivePlaylist()
  },
  removePlaylist: async (playlistId) => {
    await window.api.playlists.remove(playlistId)
    await get().loadPlaylists()
    if (get().activePlaylistId === playlistId) set({ activePlaylistId: null, playlistDetail: null })
    if (get().playQueue?.playlistId === playlistId) get().stopPlayAll()
  },
  deletePlaylistWithUndo: async (playlistId) => {
    // Best-effort snapshot for Undo -- if this fails, fall back to a plain
    // (non-undoable) delete rather than blocking the deletion on it.
    let snapshot: PlaylistDetail | null = null
    try {
      snapshot = await window.api.playlists.getTree(playlistId)
    } catch {
      snapshot = null
    }
    try {
      await get().removePlaylist(playlistId)
    } catch (err) {
      get().showToast(`Could not delete playlist: ${(err as Error).message}`)
      return
    }
    if (!snapshot) {
      get().showToast('Playlist deleted.')
      return
    }
    get().showUndoToast(`Deleted "${snapshot.name}".`, () => {
      void get().restorePlaylistFromSnapshot(snapshot!)
    })
  },
  restorePlaylistFromSnapshot: async (snapshot) => {
    const failures: string[] = []
    let playlist: PlaylistSummary | null = null
    try {
      playlist = await get().createPlaylist(snapshot.name)
    } catch (err) {
      get().showToast(`Could not restore "${snapshot.name}": ${(err as Error).message}`)
      return
    }
    try {
      await restorePlaylistItems(snapshot.items, playlist.id, null, get(), failures)
      await get().loadPlaylists()
      void get().selectPlaylist(playlist.id)
    } catch (err) {
      failures.push((err as Error).message)
    }
    get().showToast(
      failures.length > 0
        ? `Restored "${snapshot.name}" with ${failures.length} issue${failures.length === 1 ? '' : 's'}.`
        : `Restored "${snapshot.name}".`
    )
  },

  activePlaylistId: null,
  playlistDetail: null,
  selectPlaylist: async (playlistId) => {
    set({ activePlaylistId: playlistId, playlistDetail: null })
    if (playlistId !== null) {
      await get().refreshActivePlaylist()
      // One-time "seen" clear: this view still shows any NEW badges just
      // fetched above, but persist the clear now so the *next* time this
      // playlist is selected, they're gone -- never on a rescan.
      void window.api.playlists.clearNewBadges(playlistId)
    }
  },
  refreshActivePlaylist: async () => {
    const id = get().activePlaylistId
    if (id === null) return
    const playlistDetail = await window.api.playlists.getTree(id)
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
  moveItemToGroup: async (itemId, newParentGroupId) => {
    await window.api.playlists.moveItemToGroup(itemId, newParentGroupId)
    await get().refreshActivePlaylist()
  },
  addLinkedFolder: async (playlistId, parentGroupId, folderPath) => {
    const folder = folderPath ?? (await window.api.playlists.selectFolder())
    if (!folder) return
    const result = await window.api.playlists.addLinkedFolder(playlistId, parentGroupId, folder)
    await get().refreshActivePlaylist()
    get().showToast(`Linked folder added ${result.added} item${result.added === 1 ? '' : 's'}.`)
  },
  rescanLinkedFolder: async (itemId) => {
    const result = await window.api.playlists.rescanLinkedFolder(itemId)
    await get().refreshActivePlaylist()
    get().showToast(result.added > 0 ? `Found ${result.added} new item${result.added === 1 ? '' : 's'}.` : 'No new files found.')
  },
  addCurrentRecordingToActivePlaylist: async () => {
    const recording = get().selectedRecording
    const playlistId = get().activePlaylistId
    if (!recording || playlistId === null) {
      get().showToast('Pick a playlist in the Lists tab first.')
      return
    }
    await get().addRecordingToPlaylist(playlistId, recording.id, null)
    get().showToast(`Added to playlist.`)
  },

  playQueue: null,
  startPlayAll: async (playlistId) => {
    const detail = await window.api.playlists.getTree(playlistId)
    const items = flattenRecordings(detail.items)
    if (items.length === 0) {
      get().showToast('This playlist is empty.')
      return
    }
    set({ tab: 'player', playQueue: { playlistId, playlistName: detail.name, items, index: 0 } })
    get().selectRecording(items[0], patientIdForRecording(get().patients, items[0]))
  },
  stopPlayAll: () => set({ playQueue: null }),
  playQueueNext: () => {
    const q = get().playQueue
    if (!q) return
    if (q.index + 1 >= q.items.length) {
      set({ playQueue: null })
      return
    }
    const index = q.index + 1
    set({ playQueue: { ...q, index } })
    get().selectRecording(q.items[index], patientIdForRecording(get().patients, q.items[index]))
  },
  playQueuePrev: () => {
    const q = get().playQueue
    if (!q || q.index === 0) return
    const index = q.index - 1
    set({ playQueue: { ...q, index } })
    get().selectRecording(q.items[index], patientIdForRecording(get().patients, q.items[index]))
  },
  playQueueRandom: () => {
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
    set({ playQueue: { ...q, index } })
    get().selectRecording(q.items[index], patientIdForRecording(get().patients, q.items[index]))
  },

  compareOpen: false,
  compareRecording: null,
  compareLinked: true,
  compareActivePane: 0,
  toggleCompare: () =>
    set((state) =>
      state.compareOpen
        ? { compareOpen: false, compareRecording: null, compareLinked: true, compareActivePane: 0 }
        : { compareOpen: true }
    ),
  setCompareRecording: (recording) => set({ compareRecording: recording }),
  toggleCompareLink: () => {
    set((state) => ({ compareLinked: !state.compareLinked }))
    get().showToast(get().compareLinked ? 'Panes linked.' : 'Panes unlinked.')
  },
  setCompareActivePane: (pane) => set({ compareActivePane: pane }),

  resumePrompt: null,
  checkResumePrompt: () => {
    const { settings, patients } = get()
    if (!settings.rememberPosition) return
    if (!settings.lastRecordingId || !settings.lastPositionSeconds || settings.lastPositionSeconds < 3) return
    const recording = findRecordingById(patients, settings.lastRecordingId)
    if (!recording) return
    set({ resumePrompt: { recording, patientId: patientIdForRecording(patients, recording), positionSeconds: settings.lastPositionSeconds } })
  },
  dismissResumePrompt: () => {
    set({ resumePrompt: null })
    void window.api.settings.setResume(null, 0)
  },
  applyResumePrompt: () => {
    const prompt = get().resumePrompt
    if (!prompt) return
    set({ resumePrompt: null, resumeSeekSeconds: prompt.positionSeconds })
    get().selectRecording(prompt.recording, prompt.patientId)
  },

  resumeSeekSeconds: null,
  consumeResumeSeek: () => {
    const value = get().resumeSeekSeconds
    set({ resumeSeekSeconds: null })
    return value
  },
  saveResumePoint: (recordingId, positionSeconds) => {
    if (!get().settings.rememberPosition) return
    void window.api.settings.setResume(recordingId, positionSeconds)
  }
}))
