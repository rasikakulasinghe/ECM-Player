import { runCloseRequest } from './lib/closeRequest'
import { reportFailure } from './lib/reportFailure'
import { runStartupLoads } from './lib/startupLoads'
import { isFirstRun } from './state/initialSettings'
import { appEscapeAction, shortcutMayOpen } from './lib/escapeLayer'
import { dropEnding } from './lib/dropPlay'
import { useEffect, useMemo, useRef, useState } from 'react'
import { projectorMemory, refreshAfterMissing, useAppStore } from './state/store'
import { awayPayload } from './lib/projectorMirror'
import TitleBar from './components/TitleBar'
import Masked from './components/Masked'
import { MAIN_TABPANEL_ID, mainTabId } from './components/TabBar'
import FirstRunTour from './components/FirstRunTour'
import SideRail from './components/SideRail'
import SidePanel, { SIDE_PANEL_CONTENT_ID, sideRailItemId } from './components/SidePanel'
import Stage from './components/Stage'
import FileListPanel from './components/FileListPanel'
import SettingsModal from './components/SettingsModal'
import SearchEverything from './components/SearchEverything'
import ImportModal from './components/Import'
import CompareChooser from './components/CompareChooser'
import CompareDiscardDialog from './components/CompareDiscardDialog'
import CompareKeepDialog from './components/CompareKeepDialog'
import MissingFilesDialog from './components/MissingFilesDialog'
import ExportModal from './components/Playlists/ExportModal'
import RelinkDialog from './components/RelinkDialog'
import Playlists from './components/Playlists'
import Converter from './components/Converter'
import ResumeDialog from './components/ResumeDialog'
import { isTypingTarget } from './lib/isTypingTarget'
import { opensShortcuts } from './lib/shortcutsKey'
import { cleanIpcError } from './lib/ipcError'
import { dropMessage } from './lib/dropMessage'
import type { DropToPlayResult } from '@shared/types'
import ConfirmDeletePlaylistDialog from './components/Playlists/ConfirmDeletePlaylistDialog'

const TEXT_SIZE_PX: Record<string, number> = { small: 13, medium: 14.5, large: 16.5 }

/** How many modal dialogs are on screen. */
const openModals = (): number => document.querySelectorAll('[aria-modal="true"]').length

export default function App(): JSX.Element {
  const tab = useAppStore((s) => s.tab)
  const loadSettings = useAppStore((s) => s.loadSettings)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const loadMarks = useAppStore((s) => s.loadMarks)
  const openSettings = useAppStore((s) => s.openSettings)
  const settings = useAppStore((s) => s.settings)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const toast = useAppStore((s) => s.toast)
  const undoToast = useAppStore((s) => s.undoToast)
  const dismissUndoToast = useAppStore((s) => s.dismissUndoToast)
  const checkResumePrompt = useAppStore((s) => s.checkResumePrompt)
  const openSearch = useAppStore((s) => s.openSearch)
  const openImport = useAppStore((s) => s.openImport)
  const exportOpen = useAppStore((s) => s.exportOpen)
  const exportInitialPlaylistId = useAppStore((s) => s.exportInitialPlaylistId)
  const closeExport = useAppStore((s) => s.closeExport)

  useEffect(() => {
    let unmounted = false
    let offRepaired: (() => void) | null = null
    // Guide §1: files deleted in File Explorer leave the list on return to the app.
    const checkMissing = (): void => void useAppStore.getState().checkMissing()
    void (async () => {
      // One failing load must not stop the others (A-65): each runs, and the failures are reported.
      const failures = await runStartupLoads([
        ['settings', loadSettings],
        ['patients', loadPatients],
        ['bookmarks', loadMarks],
        ['playlists', loadPlaylists]
      ])
      // No source folder yet: open the Sources panel, which says how to add one.
      const { settings: startSettings, settingsLoaded } = useAppStore.getState()
      if (isFirstRun(settingsLoaded, startSettings)) useAppStore.getState().showSidePanel('sources')
      else checkResumePrompt()
      if (failures.length) useAppStore.getState().showToast(`Some data could not be loaded (${failures.join('; ')}).`, 8000)
      // Subscribed only now: the reload must not run before the settings (Hide patient names) are in.
      if (!unmounted) {
        offRepaired = window.api.library.onThumbnailsRepaired(() => void useAppStore.getState().refreshAfterLibrarySave({ bustThumbs: true }))
        // Also only now, so its question never shows a name that should be hidden.
        window.addEventListener('focus', checkMissing)
        checkMissing()
      }
    })()
    return () => {
      unmounted = true
      offRepaired?.()
      window.removeEventListener('focus', checkMissing)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // N3: changes the app could not save to disk yet. Not a toast: the next message would replace it at once.
  const [saveFailing, setSaveFailing] = useState(false)
  useEffect(() => window.api.library.onSaveFailing(setSaveFailing), [])

  // Text-size preference scales the whole UI from its CSS root font-size.
  useEffect(() => {
    document.documentElement.style.fontSize = `${TEXT_SIZE_PX[settings.textSize] ?? TEXT_SIZE_PX.medium}px`
  }, [settings.textSize])

  // The projector window outlives the Stage, so its open state is followed here (App is always mounted).
  const setProjectorOpen = useAppStore((s) => s.setProjectorOpen)
  useEffect(() => {
    // F54: a close that arrives before the isOpen answer wins over that (now stale) answer.
    let closedMeanwhile = false
    const off = window.api.projector.onClosed(() => {
      closedMeanwhile = true
      setProjectorOpen(false)
    })
    // After a renderer reload: take the real state from the main process (A-68).
    void window.api.projector
      .isOpen()
      .then((open) => {
        if (open && !closedMeanwhile) setProjectorOpen(true)
      })
      .catch(() => undefined)
    return off
  }, [setProjectorOpen])

  // On another tab there is no Stage to mirror: the projector stays paused on its picture (black with
  // no recording selected), and still follows the selection and Hide patient names.
  const projectorOpen = useAppStore((s) => s.projectorOpen)
  const projectedId = useAppStore((s) => s.selectedRecording?.id ?? null)
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  useEffect(() => {
    if (!projectorOpen || tab === 'player') return
    projectorMemory.send(
      awayPayload({
        last: projectorMemory.last(),
        selectedId: projectedId,
        frame: useAppStore.getState().currentFrame,
        hidePatientNames: settings.hidePatientNames,
        imageVersion: thumbVersion,
        speed: settings.playbackSpeed
      })
    )
  }, [projectorOpen, tab, projectedId, settings.hidePatientNames, settings.playbackSpeed, thumbVersion])

  // Closing the window runs the same unsaved-drawings guard as switching recordings.
  useEffect(() => {
    return window.api.windowControls.onCloseRequested(() => {
      const { navigationGuard: guard, settleBorrowsBeforeClose } = useAppStore.getState()
      runCloseRequest({
        askDrawings: guard ? (proceed) => guard(proceed, 'close') : null,
        askBorrowed: settleBorrowsBeforeClose,
        close: () => window.api.windowControls.confirmClose()
      })
    })
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        if (shortcutMayOpen('search', openModals(), useAppStore.getState().settingsOpen)) openSearch()
        return
      }
      if (opensShortcuts(e, isTypingTarget(e.target, e.key))) {
        e.preventDefault()
        if (shortcutMayOpen('shortcuts', openModals(), useAppStore.getState().settingsOpen)) openSettings('shortcuts')
        return
      }
      if (e.key === 'Escape') {
        const state = useAppStore.getState()
        const action = appEscapeAction({
          // A dialog mid-operation (relink, import run, export…) can't be closed from here either.
          busyDialog: !!document.querySelector('[role="dialog"][data-busy="true"]'),
          searchOpen: state.searchOpen,
          relinkOpen: !!state.relinkTarget,
          importOpen: state.importOpen,
          exportOpen: state.exportOpen,
          settingsOpen: state.settingsOpen,
          query: state.query,
          panelOpen: state.panelOpen,
          // Keyboard users who tabbed into the side panel close it here (not while typing in one of its inputs).
          focusInPanel: !isTypingTarget(document.activeElement, e.key) && !!document.getElementById(SIDE_PANEL_CONTENT_ID)?.contains(document.activeElement),
          compareOpen: state.compareOpen,
          compareChooserOpen: !!state.compareChooser,
          tab: state.tab,
          otherModal: openModals() > [state.searchOpen, !!state.relinkTarget, state.importOpen, state.exportOpen, state.settingsOpen].filter(Boolean).length
        })
        if (action === 'closeSearch') state.closeSearch()
        else if (action === 'closeRelink') state.closeRelink()
        else if (action === 'closeImport') state.closeImport()
        else if (action === 'closeExport') state.closeExport()
        else if (action === 'closeSettings') state.closeSettings()
        else if (action === 'clearQuery') state.setQuery('')
        else if (action === 'closePanel') {
          // ...and land back on its rail button.
          const tab = state.sideTab
          state.togglePanel(tab)
          document.getElementById(sideRailItemId(tab))?.focus()
        } else if (action === 'closeCompare') state.toggleCompare()
        return
      }
      if (isTypingTarget(e.target, e.key)) return
      // A checkbox or radio in a dialog is no typing target, but P must not act behind the dialog.
      if (openModals() > 0) return
      // F94: plain P only, once per press.
      if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && useAppStore.getState().tab === 'player') {
        e.preventDefault()
        reportFailure(useAppStore.getState().addCurrentRecordingToActivePlaylist(), 'Could not add it to the playlist.')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openSettings, openSearch])

  // The folder of the recording on screen (masked where names are hidden), else the first source folder.
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const libraryReadFailed = useAppStore((s) => s.libraryReadFailed)
  const allPatients = useAppStore((s) => s.patients)
  const statusFolder = useMemo(() => {
    if (selectedRecording?.assessmentId != null) {
      for (const p of allPatients) {
        const visit = p.assessments.find((a) => a.id === selectedRecording.assessmentId)
        if (visit) return visit.folderPath
      }
    }
    return settings.sourceFolders[0] ?? null
  }, [selectedRecording, allPatients, settings.sourceFolders])

  const hasSources = settings.sourceFolders.length > 0

  const statusHint = useMemo(() => {
    if (tab === 'playlists') return 'F2 rename · Delete remove · drag to reorder/group · ? shortcuts'
    if (tab === 'converter') return 'Pick sources and a format, then start the conversion · ? shortcuts'
    return 'Space play · ←/→ frame · C capture · Ctrl+D compare · Ctrl+K search · ? shortcuts'
  }, [tab])

  function onDrop(e: React.DragEvent): void {
    // A drop a panel already handled (a thumbnail onto a playlist) is not for the window.
    if (e.defaultPrevented) return
    e.preventDefault()
    const files = e.dataTransfer.files
    if (files.length === 0) return
    // F94: not behind another dialog.
    if (openModals() > 0) {
      useAppStore.getState().showToast('Close the open dialog first, then drop again.')
      return
    }
    // `File.path` is gone in Electron 33+; ask preload. Read now: the drop's file list is gone after this event.
    const all = Array.from(files, (file) => window.api.getPathForFile(file))
    const paths = all.filter((p): p is string => !!p)
    void readDrop(paths, all.length - paths.length)
  }

  // N131: a newer drop is not replaced by an older one read later, and the message stays while any is being read.
  const drops = useRef({ last: 0, newestStarted: 0 })
  const [dropsReading, setDropsReading] = useState(0)
  async function readDrop(paths: string[], pathless: number): Promise<void> {
    const drop = ++drops.current.last
    setDropsReading((n) => n + 1)
    try {
      await playDropped(paths, pathless, () => {
        const end = dropEnding(drop, drops.current.newestStarted, openModals() > 0)
        if (end === 'go') drops.current.newestStarted = drop
        return end
      })
    } finally {
      setDropsReading((n) => n - 1)
    }
  }

  /** Guide §12 / §15: an export set opens Import; anything else plays, and folders of patient folders join Sources. */
  async function playDropped(paths: string[], pathless: number, startNow: () => ReturnType<typeof dropEnding>): Promise<void> {
    const store = useAppStore.getState()
    if (paths.length === 0) {
      store.showToast(dropMessage({ playing: 0, skipped: [], sourcesAdded: [], sourceRefusals: [], pathless }) ?? '', 5000)
      return
    }
    let result: DropToPlayResult
    try {
      result = await window.api.library.dropToPlay(paths)
    } catch (err) {
      store.showToast(cleanIpcError(err) || 'Could not open what was dropped.', 5000)
      return
    }
    if ('import' in result) {
      const end = startNow()
      if (end === 'blocked') store.showToast('A dialog was open, so the export folder was not imported. Close the dialog, then drop it again.', 8000)
      if (end !== 'go') return
      if (result.others > 0) store.showToast('Only the export folder is imported. Drop one export folder at a time.')
      openImport(result.import)
      return
    }
    // The Sources panel shows a new source at once (no restart); new sources and newly added files
    // show in the patient list, and the queue's files are found under their patients.
    if (result.sourcesAdded.length) {
      await useAppStore.getState().loadSettings().catch(() => undefined)
      // Scanned as Sources › Add folder… does, so scanning progress and errors show as usual.
      for (const folder of result.sourcesAdded) await useAppStore.getState().rescan(folder)
    }
    // (A rescan above reloads the patient list itself.)
    if (result.recordings.length) {
      await useAppStore.getState().loadPatients().catch((err: unknown) => useAppStore.getState().showToast(cleanIpcError(err) || 'Could not reload the patient list.'))
      // A dropped file may be one that was missing: its bookmark, notes and playlist rows show again.
      void refreshAfterMissing()
    }
    const start = result.recordings.length > 0 ? startNow() : null
    const messages = [
      dropMessage({ playing: result.recordings.length, skipped: result.skipped, sourcesAdded: result.sourcesAdded, sourceRefusals: result.sourceRefusals, pathless }),
      start === 'blocked' ? 'A dialog was open, so what was dropped did not start playing. Close the dialog, then drop it again.' : null
    ].filter(Boolean)
    if (messages.length) useAppStore.getState().showToast(messages.join(' '), 8000)
    if (start === 'go') useAppStore.getState().startDropPlay(result.recordings, result.label)
  }

  return (
    <div
      onDragOver={(e) => {
        // F94: only files from disk can be dropped here.
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={onDrop}
      style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--bg-app)', color: 'var(--text)' }}
    >
      <TitleBar />
      {/* Always mounted, like the toasts: a live region added together with its text is not announced. */}
      <div role="alert" style={{ flex: 'none' }}>
        {saveFailing ? (
          <div className="save-failing">
            Your latest changes are not saved to the disk yet. ECM Player keeps trying. Check that the disk is not full, and keep the app open until this message goes away.
          </div>
        ) : null}
      </div>
      <FirstRunTour />
      <div role="tabpanel" id={MAIN_TABPANEL_ID} aria-labelledby={mainTabId(tab)} style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {tab === 'player' ? (
          settings.fileListPosition === 'left' ? (
            // Keyed so switching the layout reorders these instead of remounting them
            // (a remount would drop the Stage's state, e.g. unsaved compare drawings).
            <>
              <SideRail key="rail" />
              <FileListPanel key="files" />
              <SidePanel key="side" />
              <Stage key="stage" />
            </>
          ) : (
            <>
              <SideRail key="rail" />
              <SidePanel key="side" />
              <Stage key="stage" />
              <FileListPanel key="files" />
            </>
          )
        ) : null}
        {tab === 'playlists' ? <Playlists /> : null}
        {tab === 'converter' ? <Converter /> : null}
      </div>
      <div
        style={{
          height: 26,
          flex: 'none',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 12px',
          fontSize: 12,
          color: 'var(--text-muted)',
          gap: 6
        }}
      >
        <span
          role="img"
          aria-label={libraryReadFailed ? 'The library could not be read' : hasSources ? 'Library loaded' : 'No folder selected'}
          style={{ width: 8, height: 8, borderRadius: '50%', background: libraryReadFailed ? 'var(--danger)' : hasSources ? 'var(--success)' : 'var(--text-muted)' }}
          title={libraryReadFailed ? 'The library could not be read' : hasSources ? 'Library loaded' : 'No folder selected'}
        />
        <span>
          Folder: {statusFolder ? <Masked text={statusFolder} /> : '—'}
        </span>
        <span style={{ flex: 1 }} />
        <span>{statusHint}</span>
      </div>
      <SettingsModal />
      <SearchEverything />
      <ImportModal />
      {exportOpen ? <ExportModal initialPlaylistId={exportInitialPlaylistId} onClose={closeExport} /> : null}
      <RelinkDialog />
      <ConfirmDeletePlaylistDialog />
      <CompareChooser />
      <CompareDiscardDialog />
      <CompareKeepDialog />
      <MissingFilesDialog />
      <ResumeDialog />
      {/* Always mounted: a live region added together with its text is not announced (CR-57). */}
        <div
          role="status"
          aria-live="polite"
          aria-atomic={false}
          style={{
            position: 'fixed',
            bottom: 40,
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            zIndex: 50
          }}
        >
          {dropsReading > 0 ? (
            <div style={{ background: 'var(--bg-button)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 16px', fontSize: 14, boxShadow: '0 8px 24px rgba(0,0,0,.4)' }}>
              Reading what was dropped&hellip;
            </div>
          ) : null}
          {toast ? (
            <div
              style={{
                background: 'var(--bg-button)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '10px 16px',
                fontSize: 14,
                boxShadow: '0 8px 24px rgba(0,0,0,.4)'
              }}
            >
              <Masked text={toast} />
            </div>
          ) : null}
          {undoToast ? (
            <div
              style={{
                background: undoToast.tone === 'success' ? 'var(--toast-success-bg)' : 'var(--bg-button)',
                border: undoToast.tone === 'success' ? '1px solid var(--toast-success-border)' : '1px solid var(--border)',
                borderRadius: 8,
                padding: '10px 10px 10px 16px',
                fontSize: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                boxShadow: '0 8px 24px rgba(0,0,0,.4)'
              }}
            >
              <span><Masked text={undoToast.message} /></span>
              <button type="button"
                className="btn btn-accent"
                style={{ height: 30, padding: '0 12px', fontSize: 13 }}
                onClick={() => {
                  const onUndo = undoToast.onUndo
                  dismissUndoToast()
                  onUndo()
                }}
              >
                Undo
              </button>
            </div>
          ) : null}
        </div>
    </div>
  )
}
