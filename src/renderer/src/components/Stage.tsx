import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import { patientIdForRecording, projectorMemory, useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import { badgeFor } from '../lib/badge'
import { isTypingTarget } from '../lib/isTypingTarget'
import { DrawingLayer, TEXT_LINE_HEIGHT, drawShapesToCanvas, labelEditorShift, textLines } from '../lib/drawingShapes'
import { countPendingSavedEdits, mergeSavedShapes, parseSavedShapes, shapesNotInSnapshot, snapshotSaved, type SavedSnapshot } from '../lib/annotationDiff'
import { BRIGHTNESS_DEFAULT, CONTRAST_DEFAULT, DEFAULT_SIDE_VIEW, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, ZOOM_TOGGLE, limitPan, savedViewToTake, viewFilterCss, zoomAt, type SideView } from '../lib/sideView'
import { useShownPicture } from '../lib/useShownPicture'
import { SPACE_IDLE, boxOrClickView, minimapViewport, panForMapPoint, rightClickView, spaceCancel, spaceDrag, spacePress, spaceRelease, type SpaceHold } from '../lib/zoomMode'
import { formatTime, stageInfoLine } from '../lib/playerChrome'
import { applyPlaybackSpeed, frozenPayload, idlePayload, stillPayload, whenOwned } from '../lib/projectorMirror'
import { mediaDisplayScale, panToMedia } from '../lib/projectorPan'
import { ERASER_RADIUS_PX, TEXT_DRAG_THRESHOLD_PX, TOOL_BY_DIGIT, buildDraggableShape, clampToPicture, clientToMediaPoint, computeFitScale, eraseHits, hitTestShape, isEmptyShape, newShapeId, onPicture, applyRedo, applyUndo, squareConstrain, type HistoryAction, type InProgressDraw } from '../lib/drawingEngine'
import { advanceStillWanted, arrowKeyAction, autoAdvanceTarget, carriedPlay, carryOnLoad, chainAfter, countdownApplies, dwellApplies, endedAction, fileStepTargets, frameAt, queueStepAvailable, playOnceLoaded, seekedByHand, skippedMessage, skipStep, switchBlocked, type PendingAdvance } from '../lib/fileStep'
import Transport from './Transport'
import PlayAllBanner from './PlayAllBanner'
import ComparePanel, { type ComparePanelHandle, type CompareSideState } from './ComparePanel'
import CompareToolbar, { ComparePaneHeader } from './CompareToolbar'
import UnpreviewablePlaceholder from './UnpreviewablePlaceholder'
import DrawToolbar, {
  DEFAULT_DRAW_COLOR,
  DEFAULT_GROUP_LAST_USED,
  DEFAULT_TEXT_SIZE_PRESET,
  DEFAULT_WIDTH_PRESET,
  TEXT_SIZE_PRESETS,
  WIDTH_PRESETS,
  type DrawMenuKey,
  type GroupLastUsed,
  type TextSizePresetKey,
  type WidthPresetKey
} from './DrawToolbar'
import type { Annotation, AnnotationView, DrawTool, Point, ProjectorSyncPayload, Recording, SaveResult, SaveWarning, Shape } from '@shared/types'
import { maskForDisplay, usePatientMask } from '../lib/usePatientMask'
import Masked from './Masked'
import LeaveDrawingsDialog from './LeaveDrawingsDialog'
import SaveConflictDialog from './SaveConflictDialog'
import { cleanIpcError, isStaleAnnotationError } from '../lib/ipcError'
import { reportFailure } from '../lib/reportFailure'
import { adoptedAnnotation, mayAdopt, tokenAfterRead, tokenAfterSave, tokenFor, type AnnotationToken } from '../lib/annotationToken'
import { compareStatusText, linkApplies } from '../lib/compareRules'
import { stageKeyAction } from '../lib/stageKeys'
import { annotatedSavePlan } from '../lib/annotatedSave'
import { DRAWINGS_UNREAD } from '../lib/annotationAfterLoad'
import DrawingsUnreadNote from './DrawingsUnreadNote'
import { captureSnapshot, registerDrawingSide, rememberOrder, restoreFromHandoff, takeHandoff, textCommitAction, type DrawingSnapshot } from '../lib/drawingHandoff'
import { keySide, leavePromptAfter, playAllPictureSeconds, stageEscLayer } from '../lib/stageRules'
import { canvasToPng, composeFrame, framePng, loadImage } from '../lib/frameCapture'
import { undoCaptureThroughGuard } from '../lib/captureUndo'
import { isPlayFailure, resumePositionOf, seekRequestExpired } from '../lib/resumeThrottle'
import { capturePlace } from '../lib/playQueueIndex'

const SAVE_WARNING_TEXT: Record<SaveWarning, string> = {
  'not-in-library': 'not added to the library (it won’t show in the file list)',
  'not-re-editable': 'its drawings can’t be edited again later',
  'shapes-not-recorded': 'the drawings weren’t recorded, so save again before leaving this picture',
  'saved-elsewhere': 'the usual folder couldn’t be written to, so it was saved in the folder shown'
}

/** Over everything but dialogs (z-index 44 and up). Not a drag handle, though it lies over the title bar. */
const FULL_SCREEN_AREA = { position: 'fixed', inset: 0, zIndex: 42, WebkitAppRegion: 'no-drag' } as CSSProperties

const BRIGHTNESS_MIN = 50
const BRIGHTNESS_MAX = 150
const CONTRAST_MIN = 50
const CONTRAST_MAX = 150

// Draw/Annotate -------------------------------------------------------------

interface TextEditorState {
  id: string
  /** Position relative to `stageContainerRef`, in real on-screen CSS px -- this input lives outside the zoom/pan transform. */
  screenX: number
  screenY: number
  /** Where the finished shape will be anchored, in native media pixels. */
  mediaPoint: Point
  value: string
  /** The existing label being edited (hidden on the stage meanwhile), or null for a new label. */
  editing: Extract<Shape, { kind: 'text' }> | null
  /** On-screen look of the editor itself. */
  fontPx: number
  /** Font size the committed label gets, in native media pixels -- fixed when the editor opens so a zoom change mid-edit can't skew it. */
  fontSizeNative: number
  color: string
  bg: string | null
}


interface TextDragState {
  shape: Extract<Shape, { kind: 'text' }>
  startClientX: number
  startClientY: number
  startPoint: Point
  moved: boolean
}

export default function Stage(): JSX.Element {
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const selectedPatientId = useAppStore((s) => s.selectedPatientId)
  const patients = useAppStore((s) => s.patients)
  const playbackPath = useAppStore((s) => s.playbackPath)
  const playbackLoading = useAppStore((s) => s.playbackLoading)
  const drawingsUnread = useAppStore((s) => s.drawingsUnreadFor !== null && s.drawingsUnreadFor === s.selectedRecording?.id)
  const playbackError = useAppStore((s) => s.playbackError)
  const annotation = useAppStore((s) => s.annotation)
  const videoNotes = useAppStore((s) => s.videoNotes)
  const setCurrentFrame = useAppStore((s) => s.setCurrentFrame)
  const currentFrame = useAppStore((s) => s.currentFrame)
  const addVideoNote = useAppStore((s) => s.addVideoNote)
  const tab = useAppStore((s) => s.tab)
  const playQueue = useAppStore((s) => s.playQueue)
  const playQueueNext = useAppStore((s) => s.playQueueNext)
  const playQueuePrev = useAppStore((s) => s.playQueuePrev)
  const playQueueRandom = useAppStore((s) => s.playQueueRandom)
  const stopPlayAll = useAppStore((s) => s.stopPlayAll)
  const compareOpen = useAppStore((s) => s.compareOpen)
  const compareRecording = useAppStore((s) => s.compareRecording)
  const compareLinked = useAppStore((s) => s.compareLinked)
  const compareActivePane = useAppStore((s) => s.compareActivePane)
  const compareOffset = useAppStore((s) => s.compareOffset)
  const swapCompare = useAppStore((s) => s.swapCompare)
  const projectorOpen = useAppStore((s) => s.projectorOpen)
  const toggleProjector = useAppStore((s) => s.toggleProjector)
  const toggleProjectorBlank = useAppStore((s) => s.toggleProjectorBlank)
  const toggleCompare = useAppStore((s) => s.toggleCompare)
  const toggleCompareLink = useAppStore((s) => s.toggleCompareLink)
  const setCompareActivePane = useAppStore((s) => s.setCompareActivePane)
  const consumeResumeSeek = useAppStore((s) => s.consumeResumeSeek)
  const saveResumePoint = useAppStore((s) => s.saveResumePoint)
  const showToast = useAppStore((s) => s.showToast)
  const settings = useAppStore((s) => s.settings)
  const fileKindFilter = useAppStore((s) => s.fileKindFilter)
  const fileStudyFilter = useAppStore((s) => s.fileStudyFilter)
  const selectRecordingStore = useAppStore((s) => s.selectRecording)
  const compareChooser = useAppStore((s) => s.compareChooser)
  const selectionSeq = useAppStore((s) => s.selectionSeq)

  const patient = patients.find((p) => p.id === selectedPatientId)
  const mask = usePatientMask()
  const isImage = selectedRecording?.kind === 'image'
  // No current ingestion path inserts a `kind: 'other'` recording row, but
  // the type system allows it -- render a placeholder instead of assuming
  // the file is video-playable (it may not even be media at all).
  const isOther = selectedRecording?.kind === 'other'

  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const stageContainerRef = useRef<HTMLDivElement>(null)
  const comparePanelRef = useRef<ComparePanelHandle>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const loop = useAppStore((s) => s.repeat)
  const toggleRepeat = useAppStore((s) => s.toggleRepeat)
  // Leaving the Player turns Repeat off, except while comparing (Compare puts it back on closing).
  useEffect(
    () => () => {
      if (!useAppStore.getState().compareOpen) useAppStore.setState({ repeat: false })
    },
    []
  )

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragState = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  // Guide §4 zoom mode (magnifier / Z) on the main stage: click zooms in, a dragged box
  // fills the stage, Space+drag pans, right-click zooms out; leaving it returns to 100%.
  const [zoomMode, setZoomMode] = useState(false)
  // The box being dragged in zoom mode, in stage-container px.
  const zoomBoxRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [zoomBox, setZoomBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  // Space held in zoom mode pans with a drag; a tap with no drag still plays/pauses (on release).
  const spaceRef = useRef<SpaceHold>(SPACE_IDLE)
  const [spaceHeld, setSpaceHeld] = useState(false)
  function setSpace(next: SpaceHold): void {
    spaceRef.current = next
    setSpaceHeld(next.held)
  }
  // The stage's size, for the mini-map.
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
  const minimapDragRef = useRef(false)

  const [brightness, setBrightness] = useState(BRIGHTNESS_DEFAULT)
  const [contrast, setContrast] = useState(CONTRAST_DEFAULT)
  const [bcOpen, setBcOpen] = useState(false)
  // The popover opens upward from the sun button in the stage's tool row.
  // `position: fixed` (from the button's rect) so the stage's overflow:hidden
  // can't clip it on a short stage. While comparing it opens downward from the compare toolbar.
  const [bcPos, setBcPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null)
  const bcPopoverRef = useRef<HTMLDivElement>(null)

  // What is in full screen: the stage alone, or (while comparing) the whole compare area -- both
  // sides, the compare toolbar and the play bar (D8).
  const [fullscreenOf, setFullscreenOf] = useState<'stage' | 'compare' | null>(null)
  const isFullscreen = fullscreenOf !== null
  const fullscreenWantedRef = useRef<'stage' | 'compare'>('stage')
  // Leaving the Player leaves full screen too.
  useEffect(
    () => () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    },
    []
  )
  const playerAreaRef = useRef<HTMLDivElement>(null)

  // Draw/Annotate state -- in memory only, cleared when the selected
  // recording changes (same session lifecycle as zoom/pan/brightness/contrast).
  const [drawMode, setDrawMode] = useState(false)
  const [tool, setTool] = useState<DrawTool>('pen')
  const [color, setColor] = useState(DEFAULT_DRAW_COLOR)
  const [widthPreset, setWidthPreset] = useState<WidthPresetKey>(DEFAULT_WIDTH_PRESET)
  const [textSizePreset, setTextSizePreset] = useState<TextSizePresetKey>(DEFAULT_TEXT_SIZE_PRESET)
  const [textBgOn, setTextBgOn] = useState(true)
  // Toolbar UI preferences -- like tool/color, these survive recording changes.
  const [groupLastUsed, setGroupLastUsed] = useState<GroupLastUsed>(DEFAULT_GROUP_LAST_USED)
  const [drawMenu, setDrawMenu] = useState<DrawMenuKey | null>(null)
  const [toolbarMini, setToolbarMini] = useState(false)
  const drawToolbarRef = useRef<HTMLDivElement>(null)
  const textDragRef = useRef<TextDragState | null>(null)
  const postCloseBoxRef = useRef<HTMLDivElement>(null)
  // Id of the text editor last cancelled (Esc, leaving draw mode, or a recording change), so its unmount blur can't commit it.
  const cancelledTextIdRef = useRef<string | null>(null)
  // Set when the right button is pressed mid-gesture (stroke, label drag or
  // pan). Its contextmenu fires on press (macOS/Linux) or on release
  // (Windows, possibly after the gesture ended) and must not zoom out either
  // way; onStageContextMenu consumes the flag.
  const suppressContextMenuRef = useRef(false)
  const strokeWidthPx = WIDTH_PRESETS.find((w) => w.key === widthPreset)?.px ?? 4
  const textSizePx = TEXT_SIZE_PRESETS.find((t) => t.key === textSizePreset)?.px ?? 20

  const [shapes, setShapesState] = useState<Shape[]>([])
  // The newest shapes, ahead of the next render: two pointer moves in one frame (eraser, label drag)
  // must each see the other's change, or erased shapes come back (F56).
  const shapesRef = useRef<Shape[]>(shapes)
  function setShapes(next: Shape[] | ((prev: Shape[]) => Shape[])): void {
    shapesRef.current = typeof next === 'function' ? next(shapesRef.current) : next
    setShapesState(shapesRef.current)
  }
  const [laserStrokes, setLaserStrokes] = useState<Shape[]>([])
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([])
  const [redoStack, setRedoStack] = useState<HistoryAction[]>([])
  const [inProgress, setInProgress] = useState<Shape | null>(null)
  const [textEditor, setTextEditor] = useState<TextEditorState | null>(null)
  // Current label editor, for async callbacks (an adopt after a save) whose render has passed.
  const textEditorRef = useRef<TextEditorState | null>(null)
  textEditorRef.current = textEditor
  const drawingRef = useRef<InProgressDraw | null>(null)
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number } | null>(null)
  // Bumped (store-wide) after an in-place re-save of an annotated picture:
  // without a version suffix the identical `src` would never reload.
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  // Bumped on each successful frame capture to replay the white flash.
  const [flashKey, setFlashKey] = useState(0)
  // Switching recordings with unsaved drawings asks first (Save / Discard / Cancel).
  const [leavePrompt, setLeavePrompt] = useState<{ proceed: () => void; reason: 'navigate' | 'close' } | null>(null)
  const [leaveSaving, setLeaveSaving] = useState(false)
  // Ctrl+S refused because the other compare side saved the same picture meanwhile:
  // "Save as new picture" / Cancel. `onDone` is the refused save's own (the leave prompt's).
  const [saveConflict, setSaveConflict] = useState<{ saveAsNew: () => Promise<void>; onDone?: (ok: boolean) => void } | null>(null)
  const [conflictSaving, setConflictSaving] = useState(false)
  const hasUnsavedDrawingsRef = useRef(false)
  const leavePromptOpenRef = useRef(false)
  const leavePromptRef = useRef<typeof leavePrompt>(null)
  // The left side's unsaved drawings were just discarded: a Stage about to unmount must not freeze them on the projector.
  const discardedLeftRef = useRef(false)
  // Latest saveAnnotatedFrame (it closes over current shapes), for the deferred Save above.
  const saveAnnotatedFrameRef = useRef<((onDone?: (ok: boolean) => void) => void) | null>(null)
  const hidePatientNames = useAppStore((s) => s.settings.hidePatientNames)
  // Recording id whose saved annotation has already been merged into `shapes`.
  const seededForRecordingRef = useRef<number | null>(null)
  // `updatedAt` of the saved annotation the left layer's drawings are based on (sent with an in-place save).
  const leftTokenRef = useRef<AnnotationToken | null>(null)
  // An in-place re-save per side whose result hasn't arrived: a second Ctrl+S meanwhile would
  // carry the old token (and be refused as stale), so it's ignored instead.
  const leftSavingRef = useRef(false)
  const rightSavingRef = useRef(false)

  // A save that does not replace the picture on screen (one made on a video, or "Save as new picture")
  // leaves the shapes drawn over it: they are no longer unsaved (A-62). Swap hands it over too (N94).
  const [savedCopy, setSavedCopy] = useState<{ recordingId: number; snapshot: SavedSnapshot } | null>(null)

  // The compare pane's own drawing state (guide §7 "Each side keeps its own drawings").
  const [compareSide, setCompareSide] = useState<CompareSideState | null>(null)
  // The right side's magnifier and sun (guide §7 "Magnifier, sun and Draw work on the active side"); fresh per recording.
  const [rightView, setRightView] = useState<SideView>(DEFAULT_SIDE_VIEW)
  useEffect(() => setRightView(DEFAULT_SIDE_VIEW), [compareRecording?.id, compareOpen])
  // Bumped when the right side's time/drawings change -- only while the projector shows it.
  const [compareMirrorTick, setCompareMirrorTick] = useState(0)
  const projectorOpenRef = useRef(false)
  const syncStateRef = useRef<ProjectorSyncPayload | null>(null)
  const syncFrameRef = useRef<number | null>(null)
  // The recording the view state below (zoom, sun, drawings, position) belongs to. It catches up with
  // a switch in the same update that resets that state, so no projector sync mixes two files.
  const [viewOwnerId, setViewOwnerId] = useState<number | null>(selectedRecording?.id ?? null)
  // Bumped when the stage pane resizes while projecting: the pan sent over (media px) depends on its size.
  const [stagePaneTick, setStagePaneTick] = useState(0)

  projectorOpenRef.current = projectorOpen
  const fps = selectedRecording?.fps ?? null
  const frameCount = selectedRecording?.frameCount ?? null
  const filterCss = viewFilterCss({ brightness, contrast })
  // The recording whose saved brightness/contrast the left side has taken (once per recording, D9). Apart from
  // the drawings' own mark: Swap hands drawings over, not brightness (N85).
  const [viewSeededFor, setViewSeededFor] = useState<number | null>(null)

  useEffect(() => {
    setPlaying(false)
    setCurrentTime(0)
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setZoomMode(false)
    zoomBoxRef.current = null
    setZoomBox(null)
    // Saved values may have been taken before the path came: they stay.
    if (viewSeededFor === null || viewSeededFor !== selectedRecording?.id) {
      setBrightness(BRIGHTNESS_DEFAULT)
      setContrast(CONTRAST_DEFAULT)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackPath])

  // Drawing layers are per-recording and in-memory only -- clear them (but
  // not drawMode/tool/color, which are toolbar preferences) whenever the
  // selected recording changes. Swap hands over the layer the right side had
  // for this recording (guide §7 "Each side keeps its own drawings"): restore that instead.
  useEffect(() => {
    const key = selectedRecording?.id ?? null
    const restored = restoreFromHandoff(key !== null ? takeHandoff(key) : null, key)
    setViewOwnerId(key)
    discardedLeftRef.current = false
    setPlaying(false)
    setCurrentTime(0)
    setDuration(0)
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setBrightness(BRIGHTNESS_DEFAULT)
    setContrast(CONTRAST_DEFAULT)
    setViewSeededFor(null)
    setShapes(restored.shapes)
    setUndoStack(restored.undoStack)
    setRedoStack(restored.redoStack)
    setSavedCopy(restored.saved && key !== null ? { recordingId: key, snapshot: restored.saved } : null)
    setLaserStrokes([])
    setInProgress(null)
    // The selection can change while focus stays in an open label editor
    // (Play All auto-advance, resume prompt, search panels -- unlike a click
    // elsewhere, which blurs and commits first). Mark the editor cancelled
    // before unmounting it, so a blur fired on removal can't commit the old
    // recording's label/shapes/history into the new one (same guard as
    // exitDrawMode). This effect runs after the commit, so `textEditor` is current.
    if (textEditor) cancelledTextIdRef.current = textEditor.id
    setTextEditor(null)
    setMediaSize(null)
    drawingRef.current = null
    textDragRef.current = null
    // Already merged on the right side: don't bring back saved shapes the user erased there.
    seededForRecordingRef.current = restored.seededKey
    // N87: the version the handed-over drawings started from, not the newest one.
    leftTokenRef.current = restored.token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRecording?.id])

  // Seed the drawing layer from a saved annotation (AD-10) once the store's
  // per-recording fetch resolves. Merged rather than replaced, so a shape
  // drawn in the moment before the fetch landed isn't discarded (undo/redo
  // track shapes by id, so prepending keeps them consistent). Seeds at most
  // once per recording, so a refetch (re-selecting the same recording, or
  // the reload after an in-place save) never re-adds shapes the user erased.
  useEffect(() => {
    // The left layer's version token: taken from the first annotation read for this recording
    // only. A later re-read (re-selecting the same recording) must not advance it while the layer
    // still holds the older drawings -- only a save result or an adopt does.
    leftTokenRef.current = tokenAfterRead(leftTokenRef.current, annotation)
    if (!annotation) return
    // D9: re-editing starts from the brightness/contrast baked into the saved picture, so a save
    // doesn't silently bring it back to 100%.
    const savedView = savedViewToTake(viewSeededFor, annotation)
    setViewSeededFor(annotation.recordingId)
    if (savedView) {
      setBrightness(savedView.brightness)
      setContrast(savedView.contrast)
    }
    if (seededForRecordingRef.current === annotation.recordingId) return
    seededForRecordingRef.current = annotation.recordingId
    try {
      const parsed: unknown = JSON.parse(annotation.shapesJson)
      if (Array.isArray(parsed)) {
        const saved = parsed as Shape[]
        setShapes((prev) => mergeSavedShapes(saved, prev))
      }
    } catch {
      // Corrupt shapesJson -- leave shapes as they are.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annotation])

  // Swap snapshots this side's layer to hand it to the right (guide §7). The
  // ref is refreshed every render, so the registered getter always sees current state.
  const leftSnapshotRef = useRef<() => DrawingSnapshot>(() => ({ shapes: [], undoStack: [], redoStack: [], seeded: false, saved: null, token: null }))
  leftSnapshotRef.current = () => {
    const d = drawingRef.current
    const drag = textDragRef.current
    return captureSnapshot({
      shapes,
      undoStack,
      redoStack,
      seeded: !!selectedRecording && seededForRecordingRef.current === selectedRecording.id,
      saved: savedCopy && savedCopy.recordingId === selectedRecording?.id ? savedCopy.snapshot : null,
      token: leftTokenRef.current,
      draft: textEditor && cancelledTextIdRef.current !== textEditor.id ? textEditor : null,
      dragOrigin: drag?.moved ? drag.shape : null,
      erasing: d?.tool === 'eraser' ? d.erased : null,
      erasingOrder: d?.order
    })
  }
  useEffect(() => {
    registerDrawingSide('left', () => leftSnapshotRef.current())
    return () => registerDrawingSide('left', null)
  }, [])

  // Ids of the shapes already burned into the annotated file on disk. Where
  // that file is what's shown (the stage outside draw mode, and the projector
  // always), overlaying those shapes again would draw them twice.
  const savedShapesById = useMemo(() => parseSavedShapes(annotation?.shapesJson), [annotation])
  const savedShapeIds = useMemo(() => new Set(savedShapesById.keys()), [savedShapesById])
  // While drawing on an annotated picture, or at another brightness than its saved one, its pristine base is
  // shown instead of the public annotated file (which already has the saved shapes and brightness burned in),
  // so the live view and the Ctrl+S composite both start from clean pixels.
  const picture = useShownPicture({
    recordingId: selectedRecording?.id ?? null,
    fileSrc: isImage && playbackPath ? toFileUrl(playbackPath, thumbVersion) : null,
    annotation,
    viewSeededFor,
    drawing: drawMode,
    view: { brightness, contrast },
    version: thumbVersion
  })
  const unsavedShapes = useMemo(() => shapes.filter((s) => !savedShapeIds.has(s.id)), [shapes, savedShapeIds])
  // Saved (burned-in) shapes that were since erased, cleared, moved or edited.
  // Those changes only reach the annotated file -- and so the stage outside
  // draw mode and the projector -- on the next Ctrl+S.
  const pendingSavedEdits = useMemo(() => countPendingSavedEdits(savedShapesById, shapes), [shapes, savedShapesById])
  const promptShapes = useMemo(
    () => shapesNotInSnapshot(savedCopy && savedCopy.recordingId === selectedRecording?.id ? savedCopy.snapshot : null, unsavedShapes),
    [savedCopy, selectedRecording?.id, unsavedShapes]
  )
  const unsavedChangeCount = promptShapes.length + pendingSavedEdits
  hasUnsavedDrawingsRef.current = unsavedChangeCount > 0 || textCommitAction(textEditor) !== null
  leavePromptOpenRef.current = leavePrompt !== null
  leavePromptRef.current = leavePrompt
  useEffect(() => {
    useAppStore.getState().setNavigationGuard((proceedRaw, reason = 'navigate') => {
      // Closing the app also drops the compare pane's own drawings: ask about those too (after the left side's).
      const rightUnsaved = (): boolean => reason === 'close' && useAppStore.getState().compareRightUnsaved > 0
      const proceed = (): void => {
        if (rightUnsaved()) useAppStore.setState({ compareDiscardPrompt: { proceed: proceedRaw } })
        else proceedRaw()
      }
      if (!hasUnsavedDrawingsRef.current) {
        if (!rightUnsaved()) return false
        proceed()
        return true
      }
      // Keep the first pending switch: a later automatic one (Play all
      // advancing behind the prompt) must not replace the user's own choice.
      // Closing the app takes priority over any pending switch.
      setLeavePrompt((pending) => leavePromptAfter(pending, { proceed, reason }))
      videoRef.current?.pause()
      return true
    })
    return () => useAppStore.getState().setNavigationGuard(null)
  }, [])
  const unsavedSummary =
    unsavedChangeCount === 0
      ? ''
      : [
          promptShapes.length > 0 ? `${promptShapes.length} unsaved drawing${promptShapes.length === 1 ? '' : 's'} on screen` : null,
          pendingSavedEdits > 0 ? `${pendingSavedEdits} change${pendingSavedEdits === 1 ? '' : 's'} to saved drawings not saved yet (Ctrl+S)` : null
        ]
          .filter(Boolean)
          .join('; ') + ' — click to edit'
  const stageShapes = picture.showsBase ? shapes : unsavedShapes
  // The projector loads its own images: it gets the shapes that go with the one asked for.
  const projectedShapes = picture.wantsBase ? shapes : unsavedShapes

  function syncFrame(time: number): void {
    setCurrentTime(time)
    if (fps) setCurrentFrame(frameAt(time, fps, frameCount))
  }

  // Previous / next file arrows (guide §3). A video's play state follows to the next video
  // reached; pictures and other files pass the last video's state through.
  const setPlayCarry = useAppStore((s) => s.setPlayCarry)
  const stepPatient = patients.find((p) => p.id === selectedPatientId)
  const stepTargets = useMemo(() => {
    if (playQueue) {
      const a = queueStepAvailable(playQueue.index, playQueue.items.length)
      return {
        prev: a.prev ? playQueue.items[playQueue.index - 1] : null,
        next: a.next ? playQueue.items[playQueue.index + 1] : null
      }
    }
    const all = stepPatient ? stepPatient.assessments.flatMap((a) => a.recordings) : []
    return fileStepTargets(all, selectedRecording?.id ?? null, fileKindFilter, fileStudyFilter, compareOpen ? (compareRecording?.id ?? null) : null)
  }, [playQueue, stepPatient, selectedRecording?.id, fileKindFilter, fileStudyFilter, compareOpen, compareRecording?.id])

  function stepFile(dir: 'prev' | 'next'): void {
    const target = stepTargets[dir]
    if (!target || !selectedRecording) return
    const play = carriedPlay(selectedRecording.kind === 'video' && !!playbackPath && !playbackLoading, playing, selectedRecording.id, useAppStore.getState().playCarry)
    const remember = (): void => setPlayCarry({ recordingId: target.id, play })
    if (playQueue) {
      if (dir === 'next') playQueueNext(remember)
      else playQueuePrev(remember)
      return
    }
    selectRecordingStore(target, selectedPatientId, remember)
  }

  // Auto-advance (guide §3): `autoChain` is the selection it made itself, so only a picture reached
  // that way counts down. A video's end reached by hand doesn't move on.
  const [autoChain, setAutoChain] = useState<number | null>(null)
  const endByHandRef = useRef(false)

  /** The file that follows the open one in its patient's folder, with that patient's id. */
  function autoTarget(): { target: Recording; patientId: string } | null {
    if (!selectedRecording) return null
    const patientId = patientIdForRecording(patients, selectedRecording)
    // Another patient's folder has been opened meanwhile (search): don't jump back by ourselves.
    if (patientId !== selectedPatientId) return null
    const own = patients.find((p) => p.id === patientId)
    if (!own) return null
    const target = autoAdvanceTarget(
      own.assessments.flatMap((a) => a.recordings),
      selectedRecording.id,
      settings.afterVideoEndsMode,
      fileKindFilter,
      fileStudyFilter,
      settings.autoAdvancePictureSeconds
    )
    return target ? { target, patientId: own.id } : null
  }

  function isSwitchBlocked(): boolean {
    const modal = !!document.querySelector('[aria-modal="true"]')
    const typing = !!document.activeElement?.matches('textarea, input:not([type]), input[type="text"], input[type="search"]')
    const stroke = !!drawingRef.current || !!textDragRef.current
    return switchBlocked({ leavePrompt: leavePromptOpenRef.current, compareChooser: !!compareChooser, modal, typing, stroke })
  }

  // A move to the next file that was due while something blocked it: made once nothing does (CR-33).
  const [pendingAdvance, setPendingAdvance] = useState<PendingAdvance | null>(null)

  /** Every move the app makes by itself: auto-advance, and Play all's end of video or picture timer. */
  function advance(kind: PendingAdvance['kind']): void {
    if (isSwitchBlocked()) {
      setPendingAdvance({ kind, selection: useAppStore.getState().selectionSeq, chain: autoChain })
      return
    }
    setPendingAdvance(null)
    // Past a file that can't be played, a video paused before it leaves the next one paused too.
    const { playCarry, selectionSeq: seq } = useAppStore.getState()
    const keepPaused = unplayableSeqRef.current === seq && playCarry?.play === false
    const remember = keepPaused ? (): void => setPlayCarry({ recordingId: useAppStore.getState().selectedRecording!.id, play: false }) : undefined
    if (kind === 'queueNext') playQueueNext(remember)
    else if (kind === 'queuePrev') playQueuePrev(remember)
    else if (kind === 'queueRandom') playQueueRandom()
    else {
      setAutoChain(null)
      const next = autoTarget()
      if (!next) return
      selectRecordingStore(next.target, next.patientId, () => {
        setPlayCarry(playOnceLoaded(next.target.id))
        setAutoChain(useAppStore.getState().selectionSeq)
      })
    }
  }
  const advanceRef = useRef(advance)
  advanceRef.current = advance

  // Guide §12 (N78): Play all goes past a file that can't be played, and says how many it has skipped.
  const unplayableSeqRef = useRef<number | null>(null)
  function skipUnplayable(): void {
    const { playQueue: q, selectedRecording: open, selectionSeq: seq, markQueueSkipped } = useAppStore.getState()
    if (!q || !open || q.items[q.index]?.id !== open.id || unplayableSeqRef.current === seq) return
    unplayableSeqRef.current = seq
    showToast(skippedMessage(markQueueSkipped(open.id)), 5000)
    advance(skipStep(!!q.goingBack, q.index))
  }
  const skipUnplayableRef = useRef(skipUnplayable)
  skipUnplayableRef.current = skipUnplayable
  // N92: the file on screen could not be shown: say so instead of a black stage.
  const mediaKey = `${selectionSeq}|${playbackPath}`
  const [failedMedia, setFailedMedia] = useState<string | null>(null)
  const mediaFailed = failedMedia === mediaKey
  /** Counts Try again, for the projector: it may have failed on the same file. */
  const [mediaTries, setMediaTries] = useState(0)
  function retryMedia(): void {
    if (!selectedRecording) return
    setFailedMedia(null)
    setMediaTries((n) => n + 1)
    void useAppStore.getState().loadPlayback(selectedRecording.id)
  }
  function onMediaFailed(): void {
    setFailedMedia(mediaKey)
    setPlaying(false)
    setMediaSize(null)
    skipUnplayable()
  }
  const isUnplayable = !!playbackError || selectedRecording?.kind === 'other'
  useEffect(() => {
    if (isUnplayable) skipUnplayableRef.current()
  }, [isUnplayable, selectionSeq])

  function retryAdvance(): void {
    if (!pendingAdvance) return
    const video = isImage ? null : videoRef.current
    const wanted = advanceStillWanted(pendingAdvance, {
      selection: useAppStore.getState().selectionSeq,
      chain: autoChain,
      repeat: loop,
      comparing: compareOpen,
      picture: isImage,
      // Playing, or stepped by hand: the user is back with this video.
      resumed: !!video && (!video.paused || endByHandRef.current)
    })
    if (!wanted) setPendingAdvance(null)
    else if (!isSwitchBlocked()) advance(pendingAdvance.kind)
  }
  const retryAdvanceRef = useRef(retryAdvance)
  retryAdvanceRef.current = retryAdvance
  useEffect(() => {
    if (!pendingAdvance) return
    // Dialogs, focus and strokes report no change of their own: look again until free.
    const tick = setInterval(() => retryAdvanceRef.current(), 300)
    return () => clearInterval(tick)
  }, [pendingAdvance])

  function togglePlay(): void {
    const el = videoRef.current
    if (!el) return
    if (el.paused) playReported(el)
    else el.pause()
  }

  function playReported(el: HTMLVideoElement): void {
    el.play().catch((err: unknown) => {
      if (isPlayFailure(err)) showToast('Could not play this video.')
    })
  }

  // Jump requests from outside the Stage (note times, search): wait until the media is ready.
  const seekRequest = useAppStore((s) => s.seekRequest)
  // The media path whose metadata has loaded -- so a jump into another recording waits for *its* video.
  const [metadataLoadedFor, setMetadataLoadedFor] = useState<string | null>(null)
  const preparedAtRef = useRef(0)
  useEffect(() => {
    if (!playbackLoading) preparedAtRef.current = Date.now()
  }, [playbackLoading, playbackPath])
  useEffect(() => {
    if (!seekRequest) return
    // Expire a request whose recording never became playable (no fps, failed load).
    if (seekRequestExpired({ askedAt: seekRequest.at, preparing: playbackLoading, preparedAt: preparedAtRef.current, now: Date.now() })) {
      useAppStore.getState().clearSeekRequest()
      return
    }
    if (!fps || !duration) return
    if (selectedRecording?.id !== seekRequest.recordingId || !playbackPath || metadataLoadedFor !== playbackPath) return
    seekTo(seekRequest.frame / fps)
    useAppStore.getState().clearSeekRequest()
  }, [seekRequest, fps, duration, selectedRecording?.id, playbackPath, playbackLoading, metadataLoadedFor])

  function seekTo(time: number): void {
    const el = videoRef.current
    if (!el) return
    el.currentTime = Math.max(0, Math.min(duration || time, time))
  }

  function stepFrame(delta: number): void {
    if (!fps) return
    const el = videoRef.current
    if (!el) return
    el.pause()
    // From the video's own position (F68): the store's frame lags behind until timeupdate/seeked,
    // so a held key would collapse several steps into one.
    const wanted = Math.max(0, frameAt(el.currentTime, fps, frameCount) + delta)
    const next = frameCount ? Math.min(wanted, frameCount - 1) : wanted
    seekTo(next / fps)
  }

  // Resume a saved position once, the first time this recording's metadata loads.
  function handleLoadedMetadata(d: number, mediaW: number, mediaH: number): void {
    applyPlaybackSpeed(videoRef.current, useAppStore.getState().settings.playbackSpeed)
    setDuration(d)
    // The store's current path (not this render's), so a path change mid-load can't mis-match.
    setMetadataLoadedFor(useAppStore.getState().playbackPath)
    setMediaSize({ w: mediaW, h: mediaH })
    const openedId = useAppStore.getState().selectedRecording?.id
    const resumeAt = consumeResumeSeek(openedId)
    if (resumeAt) seekTo(resumeAt)
    // Reached by Play all, auto-advance or a drop, or by a file arrow while the last video was playing.
    const onLoad = carryOnLoad(useAppStore.getState().playCarry, openedId)
    setPlayCarry(onLoad.carry)
    if (onLoad.play) void videoRef.current?.play().catch(() => {})
  }

  // Periodically remember playback position so the app can offer to resume next
  // launch. Read through a ref, so the interval itself doesn't reset on every
  // render (which would never let it actually fire).
  const resumePositionRef = useRef<() => number | null>(() => null)
  resumePositionRef.current = () =>
    resumePositionOf({
      isVideo: selectedRecording?.kind === 'video',
      mediaReady: duration > 0 && !!playbackPath && metadataLoadedFor === playbackPath,
      seconds: videoRef.current?.currentTime
    })
  useEffect(() => {
    if (!selectedRecording) return
    const id = selectedRecording.id
    const t = setInterval(() => {
      const seconds = resumePositionRef.current()
      if (seconds !== null) saveResumePoint(id, seconds)
    }, 5000)
    return () => clearInterval(t)
  }, [selectedRecording, saveResumePoint])

  function zoomBy(delta: number): void {
    // About the centre, like the right side (N97).
    applyMainView(zoomAt(mainView(), zoom + delta, 0, 0))
  }

  function resetZoom(): void {
    dragState.current = null // a pan in progress would otherwise shift the un-zoomed image
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  /** The main stage's zoom/pan as a SideView (for the shared zoom helpers). */
  function mainView(): SideView {
    return { zoom, pan, brightness, contrast }
  }

  /** `pan` kept so the picture can't leave the stage (N97). */
  function limitedPan(at: { x: number; y: number }, atZoom: number): { x: number; y: number } {
    const rect = stageContainerRef.current?.getBoundingClientRect()
    if (!rect || !mediaSize) return at
    const scale = computeFitScale(rect, mediaSize.w, mediaSize.h, false)
    return limitPan(at, atZoom, { w: rect.width, h: rect.height }, mediaSize.w * scale, mediaSize.h * scale)
  }

  function applyMainView(v: SideView): void {
    setZoom(v.zoom)
    setPan(limitedPan(v.pan, v.zoom))
  }

  /** A stage-container point (CSS px from its top-left) for a mouse event. */
  function stagePoint(e: { clientX: number; clientY: number }): { x: number; y: number; w: number; h: number } | null {
    const rect = stageContainerRef.current?.getBoundingClientRect()
    if (!rect) return null
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width, h: rect.height }
  }

  function leaveZoomMode(): void {
    setZoomMode(false)
    // A Space still held when the mode ends must not play/pause on its release.
    setSpace(spaceCancel(spaceRef.current))
    zoomBoxRef.current = null
    setZoomBox(null)
    resetZoom()
  }

  /** Magnifier / Z on the main stage: enter zoom mode (keeping the zoom level), or leave it back to 100%. */
  function toggleZoomMode(): void {
    if (zoomMode) {
      leaveZoomMode()
      return
    }
    // Draw mode and zoom mode are exclusive (the zoom level is kept).
    if (drawMode) exitDrawMode()
    setZoomMode(true)
  }

  /** Magnifier / Z: the right side keeps its plain 2x toggle while active (guide §7). */
  function magnifierAction(): void {
    if (rightDrawActive) setRightView((v) => ({ ...v, zoom: v.zoom > ZOOM_MIN ? ZOOM_MIN : ZOOM_TOGGLE, pan: { x: 0, y: 0 } }))
    else toggleZoomMode()
  }

  function finishZoomBox(): void {
    const box = zoomBoxRef.current
    zoomBoxRef.current = null
    setZoomBox(null)
    const rect = stageContainerRef.current?.getBoundingClientRect()
    if (!box || !rect) return
    applyMainView(boxOrClickView(mainView(), box, rect.width, rect.height))
  }

  async function toggleFullscreen(): Promise<void> {
    if (!selectedRecording) return
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen()
      } catch (err) {
        showToast(`Could not exit full screen: ${(err as Error).message}`)
      }
      return
    }
    // D8: while comparing, the whole compare area goes full screen.
    // The whole page goes full screen and the area covers it: messages and dialogs then stay visible (N98).
    fullscreenWantedRef.current = compareOpen ? 'compare' : 'stage'
    try {
      await document.documentElement.requestFullscreen()
    } catch (err) {
      showToast(`Could not enter full screen: ${(err as Error).message}`)
    }
  }

  function resetBrightnessContrast(): void {
    setBrightness(BRIGHTNESS_DEFAULT)
    setContrast(CONTRAST_DEFAULT)
  }

  /**
   * C with the right side active: saves that side's frame, as that side shows it (sun included; an
   * annotated picture as saved). False, without saving, when that side has nothing ready yet.
   */
  function tryCaptureComparePane(): boolean {
    const target = compareRecording
    const capture = comparePanelRef.current?.getCaptureSource()
    if (!target || !capture || !capture.width || !capture.height) return false
    const frame = target.fps ? frameAt(capture.currentTime, target.fps, target.frameCount) : 0
    const place = capturePlace(useAppStore.getState().playQueue, target.id)
    framePng({ source: capture.el, width: capture.width, height: capture.height, filter: capture.filter, shapes: capture.burnedShapes })
      .then((buf) => window.api.library.saveCapture(target.id, frame, buf))
      .then((res) => onCaptureSaved(res, place))
      .catch((err) => showToast(`Could not save frame: ${cleanIpcError(err)}`))
    return true
  }

  // Shift+C: composite the main stage's current frame and the compare pane's
  // current frame side by side into one canvas, scaled to a shared height,
  // and save via the saveCompareFrame IPC call (mirrors saveCapture/
  // saveAnnotatedFrame, but writes beside the main recording with a
  // `_compare` suffix).
  function saveCombinedComparePng(): void {
    if (!selectedRecording) return

    const mainSource: HTMLVideoElement | HTMLImageElement | null = isImage ? imgRef.current : videoRef.current
    const mainWidth = isImage ? imgRef.current?.naturalWidth : videoRef.current?.videoWidth
    const mainHeight = isImage ? imgRef.current?.naturalHeight : videoRef.current?.videoHeight
    const mainTime = isImage ? 0 : videoRef.current?.currentTime ?? 0

    const compareCapture = comparePanelRef.current?.getCaptureSource()

    if (!mainSource || !mainWidth || !mainHeight || !compareCapture || !compareCapture.width || !compareCapture.height) {
      showToast('Nothing to capture yet.')
      return
    }

    const targetHeight = Math.round(Math.max(mainHeight, compareCapture.height))
    const mainDrawWidth = Math.round(mainWidth * (targetHeight / mainHeight))
    const compareDrawWidth = Math.round(compareCapture.width * (targetHeight / compareCapture.height))

    const canvas = document.createElement('canvas')
    canvas.width = mainDrawWidth + compareDrawWidth
    canvas.height = targetHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      showToast('Could not prepare the capture.')
      return
    }

    try {
      ctx.filter = picture.filter
      ctx.drawImage(mainSource, 0, 0, mainDrawWidth, targetHeight)
      ctx.filter = 'none'
      // Each side's drawings, scaled from its own media pixels (laser strokes are skipped).
      ctx.save()
      ctx.scale(mainDrawWidth / mainWidth, targetHeight / mainHeight)
      drawShapesToCanvas(ctx, stageShapes)
      ctx.restore()
      ctx.filter = compareCapture.filter
      ctx.drawImage(compareCapture.el, mainDrawWidth, 0, compareDrawWidth, targetHeight)
      ctx.filter = 'none'
      const rightShapes = comparePanelRef.current?.peekShapes() ?? []
      if (rightShapes.length) {
        ctx.save()
        ctx.translate(mainDrawWidth, 0)
        ctx.scale(compareDrawWidth / compareCapture.width, targetHeight / compareCapture.height)
        drawShapesToCanvas(ctx, rightShapes)
        ctx.restore()
      }

      const frame = fps ? frameAt(mainTime, fps, frameCount) : 0

      void canvasToPng(canvas)
        .then((buf) => window.api.library.saveCompareFrame(selectedRecording.id, frame, buf))
        .then((res) => onCaptureSaved(res, null, 'Saved combined frame'))
        .catch((err) => showToast(`Could not save combined frame: ${cleanIpcError(err)}`))
    } catch (err) {
      showToast(`Could not capture this frame: ${(err as Error).message}`)
    }
  }

  /** C (guide §5, §7): saves the active side's frame. The right side, when active, is never swapped for the left (F67). */
  function captureFrame(): void {
    if (keySide({ compareOpen, activePane: compareActivePane, hasRight: !!compareRecording, linkActive: false }).recording === 'right') {
      if (!tryCaptureComparePane()) showToast('The right side isn’t ready to capture yet.')
      return
    }

    if (!selectedRecording) return
    const img = isImage ? imgRef.current : null
    const video = isImage ? null : videoRef.current
    const source = img ?? video
    if (!source) {
      showToast(isImage ? 'No image to capture.' : 'No video to capture.')
      return
    }
    const width = img ? img.naturalWidth : video!.videoWidth
    const height = img ? img.naturalHeight : video!.videoHeight
    // Use the <video> element's own currentTime, not the store's currentFrame
    // (which only updates on timeupdate/seeked and can lag the painted frame).
    const frame = video && fps ? frameAt(video.currentTime, fps, frameCount) : 0
    if (!width || !height) {
      showToast('Nothing to capture yet.')
      return
    }
    // F67: over an annotated picture's clean base, its saved drawings go back on, so C saves
    // the picture as it is saved in either mode (drawings not yet saved are never part of C).
    const burned = img && picture.showsBase ? [...savedShapesById.values()] : undefined
    const recordingId = selectedRecording.id
    const place = capturePlace(useAppStore.getState().playQueue, recordingId)
    // The on-screen brightness/contrast is baked in, so the saved PNG matches what's visible.
    framePng({ source, width, height, filter: picture.filter, shapes: burned })
      .then((buf) => window.api.library.saveCapture(recordingId, frame, buf))
      .then((res) => onCaptureSaved(res, place))
      .catch((err) => showToast(`Could not save frame: ${cleanIpcError(err)}`))
  }

  /**
   * A frame capture (C) succeeded -- guide §5: white flash, a green "Saved"
   * message with Undo for 6 seconds, and (while playing a playlist) the new
   * picture is added to that playlist right after its video. A new annotated picture (N67) does the same
   * without the flash; `annotated.of` is the recording its drawings are on.
   */
  async function onCaptureSaved(res: SaveResult, place: ReturnType<typeof capturePlace>, label = 'Saved frame', annotated?: { of: number; undo: boolean }): Promise<void> {
    if (!annotated) setFlashKey((k) => k + 1)
    const { path, warnings = [], recordingId } = res
    let playlistNote = ''
    // A drop's queue (no playlist) is left as it is.
    if (recordingId !== undefined && place) {
      try {
        await window.api.playlists.insertRecordingAfter(place.playlistId, place.recordingId, recordingId, place.occurrence)
        // Re-read from the saved playlist so the queue and the next Play all agree on the order.
        await useAppStore.getState().reloadPlayQueue()
      } catch (err) {
        console.warn('[capture] could not add the capture to the playing playlist:', err)
        playlistNote = ' — not added to the playlist'
      }
    }
    const undoable = !annotated || (annotated.undo && isOnASide(annotated.of))
    if (warnings.length > 0 || recordingId === undefined || !undoable) {
      onLibrarySaved(`${label} to ${path}${playlistNote}`, false, warnings)
      return
    }
    void useAppStore.getState().refreshAfterLibrarySave()
    drawingUndoRef.current = annotated ? { of: annotated.of, key: `capture:${recordingId}` } : null
    useAppStore.getState().showUndoToast(
      maskForDisplay(`${label} to ${path}${playlistNote}`),
      () => {
        // F62: removing the picture on screen leaves it, so unsaved drawings on it go through the
        // same Save / Discard / Cancel prompt as any other switch; Cancel keeps the capture.
        const removeCapture = (): void => {
          void window.api.library
            .deleteCapture(recordingId)
            .then(() => {
              const s = useAppStore.getState()
              s.dropCompareRecording(recordingId)
              s.removeFromPlayQueue(recordingId)
              // If the removed picture is on screen, move on (Play all) or clear the stage.
              if (s.selectedRecording?.id === recordingId) {
                const nq = useAppStore.getState().playQueue
                const next = nq?.items[nq.index]
                if (next) useAppStore.getState().selectRecording(next, patientIdForRecording(useAppStore.getState().patients, next), undefined, { playAllStep: true })
                else
                  useAppStore.setState({
                    selectedRecording: null,
                    selectedPatientId: null,
                    playbackPath: null,
                    annotation: null,
                    videoNotes: []
                  })
              }
              if (annotated) forgetSavedCopy(annotated.of)
              void useAppStore.getState().refreshAfterLibrarySave()
              showToast('Capture removed.')
            })
            .catch((err) => showToast(`Could not undo the capture: ${cleanIpcError(err)}`))
        }
        const s = useAppStore.getState()
        undoCaptureThroughGuard(s.selectedRecording?.id === recordingId, s.navigationGuard, removeCapture)
      },
      6000,
      'success',
      `capture:${recordingId}`
    )
  }

  // Undo of a picture with drawings is offered only while they are on screen: after that it would delete their only copy.
  const drawingUndoRef = useRef<{ of: number; key: string } | null>(null)
  const isOnASide = (id: number): boolean => {
    const s = useAppStore.getState()
    return s.selectedRecording?.id === id || s.compareRecording?.id === id
  }
  function endDrawingUndo(): void {
    const { undoToast, dismissUndoToast } = useAppStore.getState()
    if (drawingUndoRef.current && undoToast?.key === drawingUndoRef.current.key) dismissUndoToast()
    drawingUndoRef.current = null
  }
  useEffect(() => {
    if (drawingUndoRef.current && !isOnASide(drawingUndoRef.current.of)) endDrawingUndo()
  }, [selectedRecording?.id, compareRecording?.id])
  useEffect(() => endDrawingUndo, [])

  /** The picture saved from these drawings was undone: they are unsaved again, on whichever side they are now. */
  function forgetSavedCopy(id: number): void {
    setSavedCopy((copy) => (copy?.recordingId === id ? null : copy))
    const right = useAppStore.getState().compareRecording
    if (right?.id === id) comparePanelRef.current?.markSaved([])
  }

  /** L / the Linked button: linking again keeps the time gap the two videos stand at. */
  function toggleLink(): void {
    const left = videoRef.current
    const right = comparePanelRef.current?.getCaptureSource()
    const ready = linkApplies(selectedRecording?.kind, compareRecording?.kind) && !!left && left.readyState > 0 && !!right
    toggleCompareLink(ready ? { left: left!.currentTime, right: right!.currentTime } : null)
  }

  // Guide §7: "Magnifier, sun and Draw work on the active side. Each side keeps its own drawings."
  // The toolbar and Ctrl+Z / Ctrl+Y / Ctrl+S act on the right side while it's active.
  const rightDrawActive = compareOpen && compareActivePane === 1 && !!compareRecording
  // The Brightness popover shows and changes the active side's sun.
  const bcValues = rightDrawActive ? rightView : { brightness, contrast }

  /**
   * The left layer becomes `saved` (this picture was saved elsewhere): history cleared, and the
   * store's annotation and the left's version token become `saved`.
   */
  function adoptSavedOnLeft(recordingId: number, saved: Annotation): void {
    if (useAppStore.getState().selectedRecording?.id !== recordingId) return
    // An open label editor belongs to the replaced layer: cancel it so its blur can't commit it here.
    const editor = textEditorRef.current
    if (editor) cancelledTextIdRef.current = editor.id
    setTextEditor(null)
    setShapes([...parseSavedShapes(saved.shapesJson).values()])
    setUndoStack([])
    setRedoStack([])
    // N85: its brightness too, or this side's next save would undo it.
    setViewSeededFor(recordingId)
    if (saved.view) {
      setBrightness(saved.view.brightness)
      setContrast(saved.view.contrast)
    }
    seededForRecordingRef.current = recordingId
    leftTokenRef.current = tokenAfterSave(leftTokenRef.current, recordingId, saved.updatedAt)
    useAppStore.setState({ annotation: saved })
  }

  /** After the right side saved `recordingId` in place: the left adopts it if it shows that picture with no unsaved drawings. */
  function adoptOnLeftIfClean(recordingId: number, shapesJson: string, updatedAt: string, view: AnnotationView): void {
    const { annotation: current, selectedRecording: shown } = useAppStore.getState()
    // Not loaded yet: its pending read brings the new version anyway. Unsaved drawings stay,
    // with the old token: the left's next save is refused instead.
    const may = mayAdopt({
      recordingId,
      shownRecordingId: shown?.id ?? null,
      loadedAnnotationRecordingId: current?.recordingId ?? null,
      unsavedCount: hasUnsavedDrawingsRef.current ? 1 : 0
    })
    if (!may || !current) return
    adoptSavedOnLeft(recordingId, adoptedAnnotation(current, { shapesJson, updatedAt, view }))
  }

  /** After the left saved `recordingId` in place: the right adopts it if it shows that picture with no unsaved drawings. */
  function adoptOnRightIfClean(recordingId: number, shapesJson: string, updatedAt: string, view: AnnotationView): void {
    const { compareOpen: open, compareRecording: right } = useAppStore.getState()
    if (open && right?.id === recordingId) comparePanelRef.current?.adoptSaved(recordingId, { shapesJson, updatedAt, view })
  }

  function activeUndo(): void {
    if (rightDrawActive) comparePanelRef.current?.undo()
    else undo()
  }

  function activeRedo(): void {
    if (rightDrawActive) comparePanelRef.current?.redo()
    else redo()
  }

  function activeClearAll(): void {
    if (!rightDrawActive) {
      clearAllShapes()
      return
    }
    if (comparePanelRef.current?.clear()) showToast('Right side drawings cleared — Ctrl+Z brings them back')
  }

  function activeSave(): void {
    if (rightDrawActive) saveRightAnnotated()
    else saveAnnotatedFrame()
  }

  /** Ctrl+S on the right side: its frame with its own drawings, saved as an annotated picture of that recording. */
  function saveRightAnnotated(): void {
    const target = compareRecording
    const panel = comparePanelRef.current
    const capture = panel?.getCaptureSource()
    if (!target || !panel || !capture || !capture.width || !capture.height) {
      showToast('Nothing to save on the right side yet.')
      return
    }
    if (panel.drawingsUnread()) {
      showToast(`${DRAWINGS_UNREAD} Click Try again on the picture first.`, 5000)
      return
    }
    if (rightSavingRef.current) {
      showToast('Still saving…')
      return
    }
    const shapesSnapshot = panel.takeShapes()
    const place = capturePlace(useAppStore.getState().playQueue, target.id)
    // An annotated picture may be re-saved with nothing on it (everything erased: back to its clean base).
    if (shapesSnapshot.length === 0 && !(target.kind === 'image' && panel.getAnnotation())) {
      showToast('Nothing drawn on the right side yet.')
      return
    }
    const { width, height } = capture
    const isPicture = target.kind === 'image'
    const frame = !isPicture && target.fps ? frameAt(capture.currentTime, target.fps, target.frameCount) : 0
    const filter = viewFilterCss(rightView)
    // D9: the sun baked into this save, kept with the drawings so a re-edit starts from it.
    const view = { brightness: rightView.brightness, contrast: rightView.contrast }
    // F65: a result that arrives after the right side changed recording must not land on the new one.
    const stillShown = (): boolean => useAppStore.getState().compareRecording?.id === target.id
    const shapesJson = JSON.stringify(shapesSnapshot)
    // An annotated picture: re-composite every shape onto its pristine base and overwrite it in place (like the main stage).
    const plan = annotatedSavePlan({ isPicture, recordingId: target.id, annotation: panel.getAnnotation(), token: panel.getToken(target.id) })
    if (plan.basePath !== null) {
      // The version this side's drawings started from: main refuses the overwrite if the left saved since.
      const { expectedUpdatedAt } = plan
      let composited: ArrayBuffer | null = null
      rightSavingRef.current = true
      void loadImage(toFileUrl(plan.basePath))
        .then((baseImg) => framePng({ source: baseImg, width: baseImg.naturalWidth, height: baseImg.naturalHeight, filter, shapes: shapesSnapshot }))
        .then((png) => {
          composited = png
          return window.api.library.saveAnnotatedFrame(target.id, 0, png, shapesJson, null, true, { expectedUpdatedAt, view })
        })
        .then(({ path, warnings = [], annotationUpdatedAt }) => {
          rightSavingRef.current = false
          // If the drawings weren't recorded, keep the old saved set: the next save re-sends them all anyway.
          if (!warnings.includes('shapes-not-recorded')) {
            if (stillShown()) comparePanelRef.current?.reloadAnnotation(shapesJson, annotationUpdatedAt, view)
            if (annotationUpdatedAt) adoptOnLeftIfClean(target.id, shapesJson, annotationUpdatedAt, view)
          }
          onLibrarySaved(`Saved right side to ${path}`, true, warnings)
        })
        .catch((err) => {
          rightSavingRef.current = false
          const png = composited
          if (png && isStaleAnnotationError(err)) {
            // The left saved this picture meanwhile: offer this side's version as a separate copy.
            setSaveConflict({
              saveAsNew: async () => {
                const saved = await window.api.library.saveAnnotatedFrame(target.id, 0, png, shapesJson, null, true, { expectedUpdatedAt: null, asNewCopy: true, view })
                void onCaptureSaved(saved, place, 'Saved right side as a new picture', { of: target.id, undo: false })
                // This side's edits now live in the copy: show the picture as it is saved now.
                const latest = await window.api.annotations.get(target.id).catch(() => null)
                if (latest && stillShown()) comparePanelRef.current?.adoptSaved(target.id, latest, true)
              }
            })
            return
          }
          showToast(`Could not save the right side: ${cleanIpcError(err)}`)
        })
      return
    }
    try {
      // A video frame keeps a clean copy (so its drawings stay re-editable); a picture is its own base.
      // Both are drawn now: the video may play on.
      const { picture: annotated, clean } = plan.layers({ source: capture.el, width, height, filter, shapes: shapesSnapshot })
      const basePromise = clean ? framePng(clean).catch(() => null) : Promise.resolve(null)
      const png = canvasToPng(composeFrame(annotated))
      rightSavingRef.current = true
      void Promise.all([png, basePromise])
        .then(([composite, base]) => window.api.library.saveAnnotatedFrame(target.id, frame, composite, shapesJson, base, false, { expectedUpdatedAt: null, view }))
        .then((res) => {
          if (stillShown()) comparePanelRef.current?.markSaved(shapesSnapshot)
          void onCaptureSaved(res, place, 'Saved right side', { of: target.id, undo: true })
        })
        .catch((err) => showToast(`Could not save the right side: ${cleanIpcError(err)}`))
        .finally(() => {
          rightSavingRef.current = false
        })
    } catch (err) {
      showToast(`Could not capture the right side: ${(err as Error).message}`)
    }
  }

  /** After any capture/annotation save succeeds: confirm it and refresh the library views. */
  function onLibrarySaved(rawMessage: string, overwroteInPlace = false, warnings: SaveWarning[] = []): void {
    // The message carries the saved path, which can include a patient-named folder.
    const message = maskForDisplay(rawMessage)
    if (warnings.length === 0) showToast(message)
    else showToast(`${message} — ${warnings.map((w) => SAVE_WARNING_TEXT[w]).join('; ')}.`, 8000)
    void useAppStore.getState().refreshAfterLibrarySave({ bustThumbs: overwroteInPlace })
  }

  // Ctrl+S: same source-frame capture as above, plus every non-laser drawn
  // shape composited on top (shapes are already stored in native media pixel
  // space, matching this canvas 1:1 -- no extra scaling needed).
  /** `onDone(ok)` reports the outcome (used by the leave-with-unsaved-drawings prompt). */
  saveAnnotatedFrameRef.current = saveAnnotatedFrame
  function saveAnnotatedFrame(onDone?: (ok: boolean) => void): void {
    if (!selectedRecording) {
      onDone?.(false)
      return
    }
    // Annotating a just-saved capture ends its Undo window (Undo would discard the drawings too).
    const undo = useAppStore.getState().undoToast
    if (undo?.key === `capture:${selectedRecording.id}`) useAppStore.getState().dismissUndoToast()

    const img = isImage ? imgRef.current : null
    const video = isImage ? null : videoRef.current
    const source = img ?? video
    if (!source) {
      showToast(isImage ? 'No image to capture.' : 'No video to capture.')
      onDone?.(false)
      return
    }
    const width = img ? img.naturalWidth : video!.videoWidth
    const height = img ? img.naturalHeight : video!.videoHeight
    const frame = video && fps ? frameAt(video.currentTime, fps, frameCount) : 0
    if (!width || !height) {
      showToast('Nothing to capture yet.')
      onDone?.(false)
      return
    }

    const shapesSnapshot = shapesRef.current
    // An annotated picture may be re-saved with nothing on it (everything erased: back to its clean base).
    if (shapesSnapshot.length === 0 && !(isImage && annotation)) {
      showToast('Nothing drawn yet.')
      onDone?.(false)
      return
    }

    const recordingId = selectedRecording.id
    const shapesJson = JSON.stringify(shapesSnapshot)
    if (drawingsUnread) {
      showToast(`${DRAWINGS_UNREAD} Click Try again on the picture first.`, 5000)
      onDone?.(false)
      return
    }
    const plan = annotatedSavePlan({ isPicture: isImage, recordingId, annotation, token: tokenFor(leftTokenRef.current, recordingId) })
    const overwritesInPlace = plan.inPlace
    const place = capturePlace(useAppStore.getState().playQueue, recordingId)
    // D9: the sun baked into this save, kept with the drawings so a re-edit starts from it.
    const view = { brightness, contrast }
    // Kept current by each save result and adopt: main refuses the overwrite if the other compare side saved since.
    const { expectedUpdatedAt } = plan
    // A second Ctrl+S before the first one's result would carry the old token, or make the picture twice (N90).
    if (leftSavingRef.current) {
      showToast('Still saving…')
      onDone?.(false)
      return
    }
    leftSavingRef.current = true
    const finish = (ok: boolean): void => {
      leftSavingRef.current = false
      onDone?.(ok)
    }

    // Re-saving an annotated picture must composite onto its pristine base. Always load it fresh
    // rather than reading the on-screen <img>: outside draw mode that shows the annotated file
    // (shapes already burned in), and just after entering draw mode it may still be loading the base.
    const from: Promise<CanvasImageSource> = plan.basePath !== null ? loadImage(toFileUrl(plan.basePath)) : Promise.resolve(source)
    let composited: ArrayBuffer | null = null
    void from
      .then((base) => {
        const { picture: annotated, clean } = plan.layers({ source: base, width, height, filter: filterCss, shapes: shapesSnapshot })
        return Promise.all([framePng(annotated), clean ? framePng(clean).catch(() => null) : null])
      })
      .then(([compositeBuf, baseBuf]) => {
        composited = compositeBuf
        // True only when we had the annotation loaded and so composited onto its base.
        return window.api.library.saveAnnotatedFrame(recordingId, frame, compositeBuf, shapesJson, baseBuf, overwritesInPlace, { expectedUpdatedAt, view })
      })
      .then((res) => {
        const { path, warnings = [], annotationUpdatedAt } = res
        // If the drawings weren't recorded, keep the in-memory shapes: reloading would re-seed stale ones.
        if (overwritesInPlace && !warnings.includes('shapes-not-recorded')) {
          if (annotationUpdatedAt) {
            // The new token right away, so a quick second Ctrl+S isn't refused before the re-read lands.
            leftTokenRef.current = tokenAfterSave(leftTokenRef.current, recordingId, annotationUpdatedAt)
            useAppStore.setState((st) =>
              st.annotation?.recordingId === recordingId ? { annotation: { ...st.annotation, shapesJson, view, updatedAt: annotationUpdatedAt } } : {}
            )
            adoptOnRightIfClean(recordingId, shapesJson, annotationUpdatedAt, view)
          }
          // Refresh the saved-shape set to what's now burned into the file
          // (the seed-once guard keeps this from re-merging shapes).
          void useAppStore.getState().loadAnnotation(recordingId)
        }
        // Not in place: the shapes stay drawn over the original, but are saved now.
        if (!overwritesInPlace) setSavedCopy({ recordingId, snapshot: snapshotSaved([...parseSavedShapes(shapesJson).values()]) })
        // An in-place overwrite keeps the path, so it also busts image caches (stage, compare, thumbnails).
        if (overwritesInPlace) onLibrarySaved(`Saved annotated frame to ${path}`, true, warnings)
        // No Undo when saved on the way out (`onDone`): the drawings leave the screen, so it would delete the only copy.
        else void onCaptureSaved(res, place, 'Saved annotated frame', { of: recordingId, undo: !onDone })
        // N89: not kept for editing -- the message says to save again before leaving, so don't leave.
        finish(!warnings.includes('shapes-not-recorded'))
      })
      .catch((err) => {
        const png = composited
        if (overwritesInPlace && png && isStaleAnnotationError(err)) {
          leftSavingRef.current = false
          // The other compare side saved this picture meanwhile: offer this side's version as a separate copy.
          setSaveConflict({
            saveAsNew: async () => {
              const saved = await window.api.library.saveAnnotatedFrame(recordingId, frame, png, shapesJson, null, true, { expectedUpdatedAt: null, asNewCopy: true, view })
              void onCaptureSaved(saved, place, 'Saved your drawings as a new picture', { of: recordingId, undo: false })
              // This side's edits now live in the copy: show the picture as it is saved now.
              const latest = await window.api.annotations.get(recordingId).catch(() => null)
              if (latest) adoptSavedOnLeft(recordingId, latest)
            },
            onDone
          })
          return
        }
        showToast(`Could not save annotated frame: ${cleanIpcError(err)}`)
        finish(false)
      })
  }

  // Draw/Annotate: pointer handling -------------------------------------

  function beginDraw(e: ReactMouseEvent): void {
    // F71: a file the app can't show has nothing to draw on (it would wait for media forever).
    if (isOther) {
      showToast('Drawing isn’t available for this file — it can’t be shown here.')
      return
    }
    const container = stageContainerRef.current
    if (!container || !mediaSize) {
      showToast('Still loading media — try again in a moment.')
      return
    }
    const rect = container.getBoundingClientRect()
    const scale = computeFitScale(rect, mediaSize.w, mediaSize.h, false)
    const point = clientToMediaPoint(e.clientX, e.clientY, rect, pan, zoom, scale, mediaSize.w, mediaSize.h)

    if (tool === 'text') {
      // Press on an existing label: a click opens it for editing, a drag moves it (decided on release).
      // The label being typed is kept first: the press above stopped the blur that would have done it (N88).
      const editingId = textEditor?.editing?.id
      commitText()
      const current = shapesRef.current
      for (let i = current.length - 1; i >= 0; i--) {
        const s = current[i]
        if (s.kind === 'text' && s.id !== editingId && hitTestShape(s, point, 0)) {
          textDragRef.current = { shape: s, startClientX: e.clientX, startClientY: e.clientY, startPoint: point, moved: false }
          return
        }
      }
      if (!onPicture(point, mediaSize.w, mediaSize.h)) return
      setTextEditor({
        id: newShapeId(),
        screenX: e.clientX - rect.left,
        screenY: e.clientY - rect.top,
        mediaPoint: point,
        value: '',
        editing: null,
        // Editor shows the label at its final on-screen size (zoom included);
        // the stored native size matches an unzoomed label.
        fontPx: textSizePx * zoom,
        fontSizeNative: textSizePx / scale,
        color,
        bg: textBgOn ? 'rgba(0,0,0,0.6)' : null
      })
      return
    }

    if (tool !== 'eraser' && !onPicture(point, mediaSize.w, mediaSize.h)) return
    const widthNative = strokeWidthPx / scale
    const eraserRadiusNative = ERASER_RADIUS_PX / scale
    const d: InProgressDraw = { id: newShapeId(), tool, start: point, points: [point], widthNative, eraserRadiusNative, erased: [], order: shapesRef.current.map((s) => s.id) }
    drawingRef.current = d

    if (tool === 'eraser') {
      eraseAt(point, eraserRadiusNative)
      return
    }
    setInProgress(buildDraggableShape(d, point, color))
  }

  function continueDraw(e: ReactMouseEvent): void {
    const d = drawingRef.current
    const container = stageContainerRef.current
    if (!d || !container || !mediaSize) return
    const rect = container.getBoundingClientRect()
    const scale = computeFitScale(rect, mediaSize.w, mediaSize.h, false)
    const point = clientToMediaPoint(e.clientX, e.clientY, rect, pan, zoom, scale, mediaSize.w, mediaSize.h)

    if (d.tool === 'eraser') {
      eraseAt(point, d.eraserRadiusNative)
      return
    }
    // Shift: a perfect circle / square (guide §6).
    const p = e.shiftKey && (d.tool === 'circle' || d.tool === 'rect') ? squareConstrain(d.start, point, mediaSize) : clampToPicture(point, mediaSize.w, mediaSize.h)
    d.points.push(p)
    setInProgress(buildDraggableShape(d, p, color))
  }

  // Text tool: dragging a label moves it live; release commits one undoable move.
  function continueTextDrag(e: ReactMouseEvent): void {
    const drag = textDragRef.current
    const container = stageContainerRef.current
    if (!drag || !container || !mediaSize) return
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) <= TEXT_DRAG_THRESHOLD_PX) return
      drag.moved = true
    }
    const rect = container.getBoundingClientRect()
    const scale = computeFitScale(rect, mediaSize.w, mediaSize.h, false)
    const point = clientToMediaPoint(e.clientX, e.clientY, rect, pan, zoom, scale, mediaSize.w, mediaSize.h)
    const at = clampToPicture({ x: drag.shape.at.x + point.x - drag.startPoint.x, y: drag.shape.at.y + point.y - drag.startPoint.y }, mediaSize.w, mediaSize.h)
    const id = drag.shape.id
    setShapes((prev) => prev.map((s) => (s.id === id && s.kind === 'text' ? { ...s, at } : s)))
  }

  function endTextDrag(): void {
    const drag = textDragRef.current
    textDragRef.current = null
    if (!drag) return
    if (!drag.moved) {
      openTextEditorFor(drag.shape)
      return
    }
    const before = drag.shape
    const moved = shapesRef.current.find((s) => s.id === before.id)
    // A drag that ends where it started changes nothing (no undo step, redo kept).
    if (!moved || moved.kind !== 'text' || (moved.at.x === before.at.x && moved.at.y === before.at.y)) return
    pushHistory({ type: 'replace', before, after: moved })
  }

  function openTextEditorFor(shape: Extract<Shape, { kind: 'text' }>): void {
    const container = stageContainerRef.current
    if (!container || !mediaSize) return
    const rect = container.getBoundingClientRect()
    const scale = computeFitScale(rect, mediaSize.w, mediaSize.h, false)
    // Inverse of clientToMediaPoint, relative to the container.
    const screenX = rect.width / 2 + pan.x + (shape.at.x - mediaSize.w / 2) * scale * zoom
    const screenY = rect.height / 2 + pan.y + (shape.at.y - mediaSize.h / 2) * scale * zoom
    // The editor reuses the label's id, which an earlier Esc may have marked as cancelled.
    cancelledTextIdRef.current = null
    setTextEditor({
      id: shape.id,
      screenX,
      screenY,
      mediaPoint: shape.at,
      value: shape.text,
      editing: shape,
      fontPx: shape.fontSize * scale * zoom,
      fontSizeNative: shape.fontSize,
      color: shape.color,
      bg: shape.bg
    })
  }

  function pushHistory(action: HistoryAction): void {
    setUndoStack((u) => [...u, action])
    setRedoStack([])
  }

  function endDraw(): void {
    const d = drawingRef.current
    drawingRef.current = null
    if (!d) return

    if (d.tool === 'eraser') {
      if (d.erased.length) pushHistory({ type: 'erase', removed: [...d.erased], order: d.order })
      return
    }

    setInProgress(null)
    const finalShape = buildDraggableShape(d, d.points[d.points.length - 1] ?? d.start, color)
    if (isEmptyShape(finalShape)) return

    if (d.tool === 'laser') {
      setLaserStrokes((ls) => [...ls, finalShape])
      return
    }

    setShapes((prev) => [...prev, finalShape])
    pushHistory({ type: 'add', shape: finalShape })
  }

  function eraseAt(p: Point, radius: number): void {
    const d = drawingRef.current
    if (!d) return
    // Reads the newest shapes, not this render's: moves can come faster than renders (F56).
    const { hit, remaining } = eraseHits(shapesRef.current, new Set(d.erased.map((s) => s.id)), p, radius)
    if (!hit.length) return
    d.erased.push(...hit)
    setShapes([...remaining])
  }

  function onStageMouseDown(e: ReactMouseEvent): void {
    // Guide §7: "Click a side" makes it active.
    if (compareOpen && compareActivePane !== 0) setCompareActivePane(0)
    if (drawMenu) {
      // An open toolbar flyout swallows the first click elsewhere.
      setDrawMenu(null)
      return
    }
    if (e.altKey && e.button === 0 && !drawMode && (zoomMode || zoom > ZOOM_MIN)) {
      // Alt+click zooms back out exactly as right-click does (guide §4 step 4, F69): one step out at the
      // pointer in zoom mode, back to 100% otherwise. Skipped in draw mode so it places a stroke instead.
      e.preventDefault()
      if (zoomMode) {
        const p = stagePoint(e)
        if (p) applyMainView(rightClickView(mainView(), p, p.w, p.h))
      } else resetZoom()
      return
    }
    if (drawMode && selectedRecording) {
      // Keep the browser from moving focus to <body> on this press -- that
      // would immediately blur (and drop) a just-opened text-label editor,
      // sending the typed letters to the global shortcuts instead.
      e.preventDefault()
      // Only the primary button draws, places, or drags labels.
      if (e.button !== 0) {
        if (e.button === 2 && (drawingRef.current || textDragRef.current)) suppressContextMenuRef.current = true
        return
      }
      beginDraw(e)
      return
    }
    if (zoomMode && selectedRecording) {
      if (e.button !== 0) {
        // Right-click zooms out (onStageContextMenu) -- but not mid-box or mid-pan.
        if (e.button === 2 && (zoomBoxRef.current || dragState.current)) suppressContextMenuRef.current = true
        return
      }
      e.preventDefault()
      if (spaceRef.current.held) {
        // Space + drag pans (only meaningful while zoomed in).
        spaceRef.current = spaceDrag(spaceRef.current)
        if (zoom > ZOOM_MIN) dragState.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
        return
      }
      const p = stagePoint(e)
      if (!p) return
      const box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }
      zoomBoxRef.current = box
      setZoomBox(box)
      return
    }
    onCanvasMouseDown(e)
  }

  function onStageContextMenu(e: ReactMouseEvent): void {
    if (drawingRef.current || textDragRef.current || suppressContextMenuRef.current) {
      // Right-click during (or begun during) a primary-button stroke/label
      // drag: don't zoom out (that would move the canvas under the shape).
      suppressContextMenuRef.current = false
      e.preventDefault()
      return
    }
    if (zoomMode && !drawMode) {
      // Zoom mode: one step out at the pointer; at 1x the pan resets and the mode stays on.
      e.preventDefault()
      if (zoomBoxRef.current || dragState.current) return
      const p = stagePoint(e)
      if (p) applyMainView(rightClickView(mainView(), p, p.w, p.h))
      return
    }
    if (zoom > ZOOM_MIN) {
      e.preventDefault()
      resetZoom()
    }
  }

  function onStageMouseMove(e: ReactMouseEvent): void {
    if ((textDragRef.current || drawingRef.current) && (e.buttons & 1) === 0) {
      // The primary release never reached the stage (e.g. window lost focus mid-drag): end the gesture now.
      onStageMouseUp()
      return
    }
    if (textDragRef.current) {
      continueTextDrag(e)
      return
    }
    if (drawingRef.current) {
      continueDraw(e)
      return
    }
    if (zoomBoxRef.current) {
      if ((e.buttons & 1) === 0) {
        // The release never reached the stage: drop the box.
        zoomBoxRef.current = null
        setZoomBox(null)
        return
      }
      const p = stagePoint(e)
      if (!p) return
      const box = { ...zoomBoxRef.current, x1: Math.max(0, Math.min(p.w, p.x)), y1: Math.max(0, Math.min(p.h, p.y)) }
      zoomBoxRef.current = box
      setZoomBox(box)
      return
    }
    onCanvasMouseMove(e)
  }

  function onStageMouseUp(e?: ReactMouseEvent): void {
    // Strokes and label drags are primary-button only; releasing another
    // button mid-gesture must not end them.
    if (e && e.button !== 0 && (textDragRef.current || drawingRef.current)) return
    if (textDragRef.current) {
      endTextDrag()
      return
    }
    if (drawingRef.current) {
      endDraw()
      return
    }
    if (zoomBoxRef.current) {
      if (e && e.button !== 0) return // another button released mid-box: keep dragging
      finishZoomBox()
      return
    }
    if (e && e.button !== 0 && dragState.current) return // another button released mid-pan: keep panning
    onCanvasMouseUp()
  }

  function onStageMouseLeave(): void {
    // Leaving mid-press on a label without dragging is not a click -- don't open the editor.
    if (textDragRef.current && !textDragRef.current.moved) {
      textDragRef.current = null
      return
    }
    onStageMouseUp()
  }

  function undo(): void {
    if (!undoStack.length) return
    const action = undoStack[undoStack.length - 1]
    setShapes((prev) => applyUndo(prev, action))
    setUndoStack(undoStack.slice(0, -1))
    setRedoStack([...redoStack, action])
  }

  function redo(): void {
    if (!redoStack.length) return
    const action = redoStack[redoStack.length - 1]
    setShapes((prev) => applyRedo(prev, action))
    setRedoStack(redoStack.slice(0, -1))
    setUndoStack([...undoStack, action])
  }

  function commitText(): void {
    // A cancelled editor may still blur on its way out -- never commit it.
    if (!textEditor || cancelledTextIdRef.current === textEditor.id) return
    const editor = textEditor
    setTextEditor(null)
    // The same label rules as the right side and a Swap snapshot (T29).
    const action = rememberOrder(textCommitAction(editor), shapesRef.current)
    if (!action) return
    setShapes((prev) => applyRedo(prev, action))
    pushHistory(action)
  }

  function cancelText(): void {
    if (textEditor) cancelledTextIdRef.current = textEditor.id
    setTextEditor(null)
  }

  /** True when a wheel/mouse event started on the drawing toolbar or the post-close box (never the stage's business). */
  function isOverDrawUi(target: EventTarget | null): boolean {
    if (!(target instanceof Node)) return false
    if (target instanceof Element && target.closest('[data-stage-overlay]')) return true
    return !!drawToolbarRef.current?.contains(target) || !!postCloseBoxRef.current?.contains(target)
  }

  function exitDrawMode(): void {
    if (textEditor) cancelledTextIdRef.current = textEditor.id
    setTextEditor(null)
    setDrawMenu(null)
    const drag = textDragRef.current
    if (drag?.moved) {
      // Abandoned mid-drag: put the label back so no move is left without a history entry.
      setShapes((prev) => prev.map((s) => (s.id === drag.shape.id ? drag.shape : s)))
    }
    textDragRef.current = null
    setDrawMode(false)
  }

  /** Selects a tool and remembers it as its group's last-used tool (toolbar buttons and digit keys). */
  function selectTool(t: DrawTool): void {
    setTool(t)
    if (t === 'pen' || t === 'line' || t === 'arrow') setGroupLastUsed((g) => ({ ...g, draw: t }))
    else if (t === 'circle' || t === 'rect') setGroupLastUsed((g) => ({ ...g, shape: t }))
  }

  function clearAllShapes(): void {
    const current = shapesRef.current
    if (!current.length) return
    pushHistory({ type: 'erase', removed: current, order: current.map((s) => s.id) })
    setShapes([])
    showToast(
      current.some((s) => savedShapeIds.has(s.id))
        ? 'Drawings cleared — press Ctrl+S to save this to the picture, Ctrl+Z brings them back'
        : 'Drawings cleared — Ctrl+Z brings them back'
    )
  }

  function clearUnsavedShapes(): void {
    if (!unsavedShapes.length) return
    const removedIds = new Set(unsavedShapes.map((s) => s.id))
    pushHistory({ type: 'erase', removed: unsavedShapes, order: shapesRef.current.map((s) => s.id) })
    setShapes((prev) => prev.filter((s) => !removedIds.has(s.id)))
    showToast('Drawings cleared — Ctrl+Z brings them back')
  }

  function toggleDrawMode(): void {
    if (drawMode) exitDrawMode()
    // F71: nothing to draw on in a file the app can't show.
    else if (isOther && !rightDrawActive) showToast('Drawing isn’t available for this file — it can’t be shown here.')
    else setDrawMode(true)
  }

  // Draw mode and zoom mode are exclusive: however draw mode turns on (D, the pen
  // button, the drawings-on-screen box), zoom mode turns off, keeping the zoom level.
  useEffect(() => {
    if (!drawMode) return
    setZoomMode(false)
    setSpace(spaceCancel(spaceRef.current))
    zoomBoxRef.current = null
    setZoomBox(null)
  }, [drawMode])

  // Draw/Annotate: projector ----------------------------------------------

  // Throttled live sync push -- coalesces bursts of state changes (e.g. an
  // in-progress freehand stroke) into at most one `pushSync` per animation
  // frame, never one per uncoalesced pointermove tick.
  // The window follows whichever recording is selected: each sync names it.
  function buildSync(): ProjectorSyncPayload {
    const hide = useAppStore.getState().settings.hidePatientNames
    if (!selectedRecording) return idlePayload(hide)
    // Guide §7: "the projector shows both sides."
    const compare =
      compareOpen && compareRecording ? { recordingId: compareRecording.id, ...(comparePanelRef.current?.getMirror() ?? { time: 0, playing: false, shapes: [] }) } : null
    // Just switched: the view state still belongs to the previous file.
    const still = { ...stillPayload({ recordingId: selectedRecording.id, frame: 0, hidePatientNames: hide, imageVersion: thumbVersion, speed: settings.playbackSpeed }), compare }
    return whenOwned<ProjectorSyncPayload>(viewOwnerId, selectedRecording.id, () => ({
      recordingId: selectedRecording.id,
      frame: currentFrame,
      zoom,
      // In media px, so the projector's differently sized pane shows the same region (see projectorPan.ts).
      pan: panToMedia(pan, mediaDisplayScale(stageContainerRef.current?.getBoundingClientRect(), mediaSize?.w, mediaSize?.h, false)),
      brightness,
      contrast,
      // Mirror exactly what the Stage shows: while drawing on an annotated
      // picture, or at a changed brightness, that's its pristine base with every shape (so pending edits to
      // saved drawings match); otherwise the annotated file at its current
      // version, overlaid only with shapes not yet burned into it.
      shapes: [...projectedShapes, ...laserStrokes],
      inProgress: inProgress ?? null,
      baseImagePath: picture.wantsBase && annotation ? annotation.basePath : null,
      burnedShapeIds: picture.wantsBase ? [...savedShapeIds] : undefined,
      viewInFile: picture.viewInFile,
      playing,
      time: currentTime,
      speed: settings.playbackSpeed,
      imageVersion: thumbVersion,
      mediaTries,
      hidePatientNames: hide,
      compare
    }), still)
  }

  useEffect(() => {
    if (!projectorOpen) return
    syncStateRef.current = buildSync()
    if (syncFrameRef.current !== null) return
    syncFrameRef.current = requestAnimationFrame(() => {
      syncFrameRef.current = null
      if (syncStateRef.current) projectorMemory.send(syncStateRef.current)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectorOpen, selectedRecording, viewOwnerId, currentFrame, playing, currentTime, zoom, pan, brightness, contrast, projectedShapes, laserStrokes, inProgress, picture.wantsBase, picture.viewInFile, annotation?.basePath, thumbVersion, hidePatientNames, compareOpen, compareRecording, compareMirrorTick, mediaSize, stagePaneTick, mediaTries, settings.playbackSpeed])

  // A smaller stage leaves less room to pan (N97).
  useEffect(() => {
    setPan((p) => {
      const next = limitedPan(p, zoom)
      return next.x === p.x && next.y === p.y ? p : next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stagePaneTick, mediaSize])

  // Leaving the Player tab freezes the projector, paused where both sides stand. A layout effect:
  // its cleanup runs while the video and the compare panel are still there to be read.
  useLayoutEffect(
    () => () => {
      if (syncFrameRef.current !== null) cancelAnimationFrame(syncFrameRef.current)
      syncFrameRef.current = null
      const last = syncStateRef.current
      const { projectorOpen: open, selectedRecording: shown } = useAppStore.getState()
      if (!open || !last) return
      const video = videoRef.current
      const time = video && video.readyState > 0 && last.recordingId === shown?.id ? video.currentTime : undefined
      projectorMemory.send(
        frozenPayload(last, {
          discardLeft: discardedLeftRef.current,
          // Still counted here: the compare panel clears it only after this cleanup.
          discardRight: useAppStore.getState().compareRightUnsaved > 0,
          time,
          frame: time !== undefined && shown?.fps ? frameAt(time, shown.fps, shown.frameCount) : undefined,
          compareTime: comparePanelRef.current?.getCaptureSource()?.currentTime
        })
      )
    },
    []
  )

  // The stage's size, for the zoom mini-map.
  useEffect(() => {
    const el = stageContainerRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      setStageSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const el = stageContainerRef.current
    if (!projectorOpen || !el) return
    const observer = new ResizeObserver(() => setStagePaneTick((n) => (n + 1) % 1_000_000))
    observer.observe(el)
    return () => observer.disconnect()
  }, [projectorOpen])

  // Laser strokes fade over ~1s, then disappear entirely -- they never enter
  // the undo stack or a Ctrl+S save.
  useEffect(() => {
    if (!laserStrokes.length) return
    let raf = 0
    const tick = (): void => {
      const now = Date.now()
      setLaserStrokes((ls) => ls.filter((s) => s.kind === 'laser' && now - s.createdAt < 1000))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [laserStrokes.length])

  function onCanvasMouseDown(e: ReactMouseEvent): void {
    // Pan with the primary button only; right-click is zoom-out (onStageContextMenu).
    if (e.button === 2 && dragState.current) suppressContextMenuRef.current = true
    if (zoom <= ZOOM_MIN || e.button !== 0) return
    dragState.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
  }

  function onCanvasMouseMove(e: ReactMouseEvent): void {
    if (!dragState.current) return
    if ((e.buttons & 1) === 0) {
      // Primary release never reached the stage (e.g. focus lost mid-pan): stop panning.
      dragState.current = null
      return
    }
    const dx = e.clientX - dragState.current.x
    const dy = e.clientY - dragState.current.y
    setPan(limitedPan({ x: dragState.current.panX + dx, y: dragState.current.panY + dy }, zoom))
  }

  function onCanvasMouseUp(): void {
    dragState.current = null
  }

  // The global keys read this render's state through a ref refreshed every render (F64): an effect with a
  // hand-kept dependency list missed some (the right side's sun, the saved drawings) and acted on stale ones.
  const keyDownRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyDownRef.current = onKeyDown
  function onKeyDown(e: KeyboardEvent): void {
      if (tab !== 'player' || isTypingTarget(e.target, e.key)) return
      // The leave prompt is modal: no stage shortcuts (Ctrl+S, Ctrl+Z, Space…) behind it.
      if (leavePromptOpenRef.current) return
      // Nor behind any other modal dialog (e.g. the Compare chooser).
      if (useAppStore.getState().compareChooser || document.querySelector('[aria-modal="true"]')) return

      const action = stageKeyAction({ key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, repeat: e.repeat })
      if (action === 'none') return
      if (action === 'held') {
        // Nor may it scroll the page.
        e.preventDefault()
        return
      }

      // The projector keys work with nothing selected too: the window stays open (black) then.
      if (!e.ctrlKey && !e.metaKey && (e.key === 'u' || e.key === 'U')) {
        toggleProjector()
        return
      }
      if (!e.ctrlKey && !e.metaKey && (e.key === 'k' || e.key === 'K')) {
        toggleProjectorBlank()
        return
      }
      if (!selectedRecording) return
      // Guide §7: the keys act on the active side (F66). Play, step and stop stay on the left while linked,
      // because the left then drives both.
      const side = keySide({
        compareOpen,
        activePane: compareActivePane,
        hasRight: !!compareRecording,
        linkActive: compareLinked && linkApplies(selectedRecording.kind, compareRecording?.kind)
      })
      const right = side.transport === 'right' ? comparePanelRef.current : null

      if (action !== 'plain') {
        e.preventDefault()
        if (action === 'undo') activeUndo()
        else if (action === 'redo') activeRedo()
        else if (action === 'save') activeSave()
        else toggleCompare()
        return
      }

      switch (e.key) {
        case ' ':
          e.preventDefault()
          if (right) {
            right.togglePlay()
            break
          }
          if (zoomMode) {
            // Zoom mode: Space held + drag pans; a tap with no drag plays/pauses on release (keyup below).
            if (!spaceRef.current.held) setSpace(spacePress(spaceRef.current))
            break
          }
          togglePlay()
          break
        case 'ArrowLeft':
        case 'ArrowRight': {
          e.preventDefault()
          const dir = e.key === 'ArrowLeft' ? -1 : 1
          const step = arrowKeyAction({ ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, repeatOn: loop, keyRepeat: e.repeat })
          if (step === 'file') stepFile(dir === -1 ? 'prev' : 'next')
          else if (step === 'seek') {
            if (right) {
              if (e.shiftKey) right.seekBy(dir)
              else right.stepFrames(dir)
            } else if (e.shiftKey) seekTo((videoRef.current?.currentTime ?? currentTime) + dir)
            else stepFrame(dir)
          }
          break
        }
        case 'r':
        case 'R':
          toggleRepeat()
          break
        case 'z':
        case 'Z':
          magnifierAction()
          break
        case 'f':
        case 'F':
          void toggleFullscreen()
          break
        case 'c':
        case 'C':
          if (e.shiftKey && !e.ctrlKey && !e.metaKey && compareOpen) {
            saveCombinedComparePng()
          } else {
            captureFrame()
          }
          break
        case 'd':
        case 'D':
          if (!e.ctrlKey && !e.metaKey) toggleDrawMode()
          break
        case 'l':
        case 'L':
          if (!e.ctrlKey && !e.metaKey && compareOpen) {
            if (!compareRecording) showToast('Pick a file to compare first.')
            else toggleLink()
          }
          break
        case '[':
          if (!e.ctrlKey && !e.metaKey && compareOpen) {
            if (!compareRecording) showToast('Pick a file to compare first.')
            else setCompareActivePane(0)
          }
          break
        case ']':
          if (!e.ctrlKey && !e.metaKey && compareOpen) {
            if (!compareRecording) showToast('Pick a file to compare first.')
            else setCompareActivePane(1)
          }
          break
        case 'b':
        case 'B':
          if (!e.ctrlKey && !e.metaKey) {
            // The note belongs to the active side's recording, at that side's frame (F66).
            const onRight = side.recording === 'right' && compareRecording
            if (onRight && compareRecording.kind === 'image') {
              showToast('Pictures have no frames, so notes are for videos only.')
              break
            }
            const noteRecordingId = onRight ? compareRecording.id : selectedRecording.id
            const noteFrame = onRight ? (comparePanelRef.current?.currentFrame() ?? 0) : videoRef.current && fps ? frameAt(videoRef.current.currentTime, fps, frameCount) : currentFrame
            reportFailure(
              addVideoNote(noteRecordingId, noteFrame, '').then(() => showToast(onRight ? 'Note added to the right side.' : 'Note added.')),
              'Could not add the note.'
            )
          }
          break
        case 's':
        case 'S':
          // D7: Stop pauses and goes back to the start (guide §3).
          if (!e.ctrlKey && !e.metaKey) {
            if (right) right.stop()
            else {
              videoRef.current?.pause()
              seekTo(0)
            }
          }
          break
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
        case '6':
        case '7':
        case '8':
          if (drawMode && !e.ctrlKey && !e.metaKey) selectTool(TOOL_BY_DIGIT[e.key])
          break
        default:
          break
      }
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent): void => keyDownRef.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  // Zoom mode's Space: released without a drag = an ordinary play/pause tap.
  useEffect(() => {
    function onKeyUp(e: KeyboardEvent): void {
      if (e.key !== ' ') return
      const wasHeld = spaceRef.current.held
      const { next, togglePlay: tap } = spaceRelease(spaceRef.current)
      setSpace(next)
      if (!wasHeld) return
      e.preventDefault()
      if (tap && !isTypingTarget(e.target, e.key)) togglePlay()
    }
    function onBlur(): void {
      setSpace(SPACE_IDLE)
    }
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // Ctrl+wheel zoom, centered on the pointer position, clamped to ZOOM_MIN/MAX.
  // Reads zoom/pan directly from component state (re-attaching on change) and
  // issues setZoom/setPan once each as plain values -- never nests one setter
  // inside the other's updater callback, which would double-apply under
  // <React.StrictMode>'s dev-mode double-invoke of updater functions.
  useEffect(() => {
    const el = stageContainerRef.current
    if (!el) return
    const container = el
    function onWheel(e: WheelEvent): void {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (isOverDrawUi(e.target)) return
      if (tab !== 'player' || !selectedRecording) return
      if (e.deltaY === 0) return

      // The same pointer-anchored rule as the right side and zoom mode (lib/sideView, T25).
      const rect = container.getBoundingClientRect()
      const qx = e.clientX - rect.left - rect.width / 2
      const qy = e.clientY - rect.top - rect.height / 2
      const view = { zoom, pan, brightness, contrast }
      const next = zoomAt(view, zoom + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP), qx, qy)
      if (next !== view) applyMainView(next)
    }
    container.addEventListener('wheel', onWheel, { passive: false })
    return () => container.removeEventListener('wheel', onWheel)
  }, [tab, selectedRecording, zoom, pan])

  // Plain wheel (no Ctrl) steps frames, per the "Mouse wheel steps" Playback setting.
  useEffect(() => {
    const el = stageContainerRef.current
    if (!el) return
    const container = el
    function onPlainWheel(e: WheelEvent): void {
      if (!settings.wheelStepFramesEnabled) return
      if (e.ctrlKey) return
      if (isOverDrawUi(e.target)) return
      if (tab !== 'player' || !selectedRecording || isImage || e.deltaY === 0) return
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      stepFrame(e.deltaY < 0 ? step : -step)
    }
    container.addEventListener('wheel', onPlainWheel, { passive: false })
    return () => container.removeEventListener('wheel', onPlainWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, selectedRecording, isImage, settings.wheelStepFramesEnabled, currentFrame, fps])

  // Playback speed preference.
  useEffect(() => {
    applyPlaybackSpeed(videoRef.current, settings.playbackSpeed)
  }, [settings.playbackSpeed, playbackPath])

  // Sync local fullscreen state off the browser event (covers Esc-driven exits
  // too), and reset a zoomed/panned view so the stage's changed pixel
  // dimensions don't leave the content visibly shifted.
  useEffect(() => {
    function onFullscreenChange(): void {
      setFullscreenOf(document.fullscreenElement ? fullscreenWantedRef.current : null)
      if (zoom > ZOOM_MIN) setPan({ x: 0, y: 0 })
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [zoom])

  // Drawing toolbar flyout: a mousedown anywhere outside the toolbar closes it.
  useEffect(() => {
    if (!drawMenu) return
    function onClickOutside(e: MouseEvent): void {
      if (drawToolbarRef.current && !drawToolbarRef.current.contains(e.target as Node)) setDrawMenu(null)
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [drawMenu])

  // The popover belongs to whichever tool row opened it.
  useEffect(() => setBcOpen(false), [compareOpen, isFullscreen])

  // Opening or closing compare changes what full screen should hold: leave it (D8).
  const compareOpenedRef = useRef(compareOpen)
  useEffect(() => {
    if (compareOpenedRef.current === compareOpen) return
    compareOpenedRef.current = compareOpen
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }, [compareOpen])

  // Brightness/contrast popover: a mousedown outside it closes it.
  useEffect(() => {
    if (!bcOpen) return
    function onClickOutside(e: MouseEvent): void {
      if (bcPopoverRef.current && !bcPopoverRef.current.contains(e.target as Node)) setBcOpen(false)
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [bcOpen])

  // Layered Esc handling for this component's own view-state layers: the
  // brightness/contrast popover, then draw mode, then full screen, then zoom
  // -- one layer per press. Attached with `capture: true` and, when a layer is
  // actually closed, stops the event with `stopImmediatePropagation` so it
  // never also reaches App.tsx's own (bubble-phase) Escape handler. When a
  // dialog is open, this does nothing and lets the dialog's own handler, or
  // that bubble-phase one, close it first. When none of
  // this component's layers are open, it does nothing and lets the keypress
  // fall through exactly as before (e.g. clearing search in App.tsx).
  useEffect(() => {
    function onKeyDownCapture(e: KeyboardEvent): void {
      if (e.key !== 'Escape') return
      const layer = stageEscLayer({
        // An open dialog closes first (N130); the leave prompt's own Escape (Cancel) keeps the label being
        // typed; a menu elsewhere (e.g. the file list's study-type menu) closes on its own Escape.
        othersFirst:
          !!document.querySelector('[aria-modal="true"]') || leavePromptOpenRef.current || (e.target instanceof Element && !!e.target.closest('[role="menu"]')),
        brightnessOpen: bcOpen,
        drawMode,
        rightLabel: !!comparePanelRef.current?.hasTextDraft(),
        label: !!textEditor,
        drawMenu: !!drawMenu,
        fullscreen: !!document.fullscreenElement,
        zoomMode,
        rightActive: rightDrawActive,
        rightZoomed: rightView.zoom > ZOOM_MIN,
        zoomed: zoom > ZOOM_MIN
      })
      if (!layer) return
      e.stopImmediatePropagation()
      if (layer === 'brightness') setBcOpen(false)
      else if (layer === 'rightLabel') comparePanelRef.current?.cancelText()
      // Cancel the label being typed/edited, leaving any existing label unchanged.
      else if (layer === 'label') cancelText()
      else if (layer === 'drawMenu') setDrawMenu(null)
      else if (layer === 'drawMode') exitDrawMode()
      else if (layer === 'fullscreen') void document.exitFullscreen().catch(() => {})
      else if (layer === 'zoomMode') leaveZoomMode()
      else if (layer === 'rightZoom') setRightView((v) => ({ ...v, zoom: ZOOM_MIN, pan: { x: 0, y: 0 } }))
      else resetZoom()
    }
    window.addEventListener('keydown', onKeyDownCapture, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDownCapture, { capture: true })
  }, [bcOpen, zoom, zoomMode, drawMode, drawMenu, textEditor, rightDrawActive, rightView.zoom])

  const marks = fps ? videoNotes.map((n) => n.frame / fps) : []

  // Image items in a Play All queue have no natural "end" event, so advance
  // after a fixed dwell time instead.
  const [dwellLeft, setDwellLeft] = useState<number | null>(null)
  useEffect(() => {
    setDwellLeft(null)
    // Nothing moves on by itself while comparing.
    // Held while drawing too (F70): counting on would end in the leave prompt, whose Cancel stops Play all.
    if (!dwellApplies({ isPicture: isImage, inQueue: !!playQueue, compareOpen, drawMode })) return
    const dwellSeconds = playAllPictureSeconds(settings.playAllPictureDurationSeconds)
    setDwellLeft(dwellSeconds)
    const start = Date.now()
    const tick = setInterval(() => {
      const left = dwellSeconds - (Date.now() - start) / 1000
      if (left <= 0) {
        clearInterval(tick)
        advanceRef.current('queueNext')
      } else {
        setDwellLeft(left)
      }
    }, 200)
    return () => clearInterval(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isImage, playbackPath, playQueue?.index, settings.playAllPictureDurationSeconds, compareOpen, drawMode])

  // Turning Repeat on, drawing or comparing ends the auto-advance chain for good.
  useEffect(() => {
    setAutoChain((chain) => chainAfter(chain, { repeat: loop, drawMode, comparing: compareOpen || !!compareChooser }))
  }, [loop, drawMode, compareOpen, compareChooser, autoChain])

  const countingDown =
    countdownApplies({
      chain: autoChain,
      selection: selectionSeq,
      isPicture: isImage,
      repeat: loop,
      drawMode,
      comparing: compareOpen || !!compareChooser,
      inQueue: !!playQueue,
      mode: settings.afterVideoEndsMode,
      pictureSeconds: settings.autoAdvancePictureSeconds
    }) &&
    !!playbackPath &&
    autoTarget() !== null
  const [autoLeft, setAutoLeft] = useState<number | null>(null)
  useEffect(() => {
    setAutoLeft(null)
    if (!countingDown) return
    const seconds = settings.autoAdvancePictureSeconds
    setAutoLeft(seconds)
    const start = Date.now()
    const tick = setInterval(() => {
      const left = seconds - (Date.now() - start) / 1000
      if (left <= 0) {
        clearInterval(tick)
        advanceRef.current('advance')
      } else {
        setAutoLeft(left)
      }
    }, 200)
    return () => clearInterval(tick)
  }, [countingDown, autoChain, settings.autoAdvancePictureSeconds])

  const badge = selectedRecording ? badgeFor(selectedRecording) : null
  const editingTextId = textEditor?.editing?.id ?? null
  const visibleStageShapes = editingTextId ? stageShapes.filter((s) => s.id !== editingTextId) : stageShapes
  const liveShapes = inProgress ? [...visibleStageShapes, ...laserStrokes, inProgress] : [...visibleStageShapes, ...laserStrokes]
  const stopToStage = (e: { stopPropagation: () => void }): void => e.stopPropagation()

  // Stage overlay (guide §4): info line, lit magnifier, mini-map while zoomed.
  // While comparing, the pane header names the patient: the line keeps to the frame and rate.
  const infoLine = selectedRecording ? mask(stageInfoLine({ patientId: compareOpen ? null : patient?.id, isImage, frame: currentFrame, frameCount, fps })) : ''
  const overlayLeft = drawMode || unsavedChangeCount > 0 ? 64 : compareOpen ? 10 : 12
  // The compare toolbar takes over from the hover tools -- except when the stage alone is in full screen,
  // where it can't be seen (the whole compare area in full screen keeps its toolbar, D8).
  const showStageTools = !compareOpen || fullscreenOf === 'stage'
  const magnifierOn = rightDrawActive ? rightView.zoom > ZOOM_MIN : zoomMode || zoom > ZOOM_MIN
  // The media's on-screen size at 1x (contained, never upscaled -- like the <video>/<img> styles below).
  const fitScale = mediaDisplayScale({ width: stageSize.w, height: stageSize.h }, mediaSize?.w, mediaSize?.h, false)
  const fitW = mediaSize ? mediaSize.w * fitScale : 0
  const fitH = mediaSize ? mediaSize.h * fitScale : 0
  const MINIMAP_MAX = 140
  const minimap =
    selectedRecording && zoom > ZOOM_MIN && fitW > 0 && fitH > 0
      ? {
          w: fitW >= fitH ? MINIMAP_MAX : Math.round((MINIMAP_MAX * fitW) / fitH),
          h: fitW >= fitH ? Math.round((MINIMAP_MAX * fitH) / fitW) : MINIMAP_MAX,
          rect: minimapViewport(mainView(), stageSize.w, stageSize.h, fitW, fitH)
        }
      : null

  // F76: the label editor follows its label through a zoom, pan or resize (placed from its media point).
  const editorScale = mediaSize && stageSize.w > 0 && stageSize.h > 0 ? computeFitScale({ width: stageSize.w, height: stageSize.h }, mediaSize.w, mediaSize.h, false) : null
  const editorPlace =
    textEditor && mediaSize && editorScale
      ? {
          x: stageSize.w / 2 + pan.x + (textEditor.mediaPoint.x - mediaSize.w / 2) * editorScale * zoom,
          y: stageSize.h / 2 + pan.y + (textEditor.mediaPoint.y - mediaSize.h / 2) * editorScale * zoom,
          fontPx: textEditor.fontSizeNative * editorScale * zoom
        }
      : textEditor
        ? { x: textEditor.screenX, y: textEditor.screenY, fontPx: textEditor.fontPx }
        : null

  /** Mini-map arrow keys (F76): move the view a step across the picture. */
  function panMapByKey(key: string): boolean {
    if (!minimap) return false
    const step = 0.05
    const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
    const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
    if (!dx && !dy) return false
    const cx = minimap.rect.x + minimap.rect.w / 2 + dx
    const cy = minimap.rect.y + minimap.rect.h / 2 + dy
    setPan(limitedPan(panForMapPoint(mainView(), { x: cx, y: cy }, fitW, fitH), zoom))
    return true
  }

  /** Mini-map click/drag: centre the stage on that point of the picture. */
  function panToMapEvent(e: { clientX: number; clientY: number; currentTarget: Element }): void {
    const r = e.currentTarget.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return
    setPan(limitedPan(panForMapPoint(mainView(), { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }, fitW, fitH), zoom))
  }

  /** The brightness / contrast button and its popover, in the stage's tool row or the compare toolbar. */
  function brightnessControl(inToolbar: boolean): JSX.Element {
    return (
      <div ref={bcPopoverRef} style={{ display: 'flex' }}>
        <button
          type="button"
          className={inToolbar ? 'cmp-btn' : `stage-tool${bcOpen ? ' is-on' : ''}`}
          onClick={(e) => {
            if (!bcOpen) {
              const rect = e.currentTarget.getBoundingClientRect()
              const right = Math.max(8, Math.min(window.innerWidth - 248, window.innerWidth - rect.right))
              setBcPos(inToolbar ? { top: rect.bottom + 8, right } : { bottom: Math.max(8, window.innerHeight - rect.top + 8), right })
            }
            setBcOpen((v) => !v)
          }}
          aria-label="Brightness and contrast"
          title="Brightness and contrast"
          aria-haspopup="dialog"
          aria-expanded={bcOpen}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
          </svg>
        </button>
        {bcOpen && bcPos ? (
          <div
            role="dialog"
            aria-label="Brightness and contrast"
            style={{
              position: 'fixed',
              top: bcPos.top,
              bottom: bcPos.bottom,
              right: bcPos.right,
              width: 240,
              background: 'var(--bg-panel)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              boxShadow: '0 12px 28px rgba(0,0,0,.45)',
              padding: 14,
              zIndex: 30,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              cursor: 'default'
            }}
          >
            {compareOpen ? <div style={{ fontSize: 12.5, fontWeight: 600 }}>{rightDrawActive ? 'Right side' : 'Left side'}</div> : null}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, color: 'var(--text-muted)' }}>
              Brightness {bcValues.brightness}%
              <input
                type="range"
                min={BRIGHTNESS_MIN}
                max={BRIGHTNESS_MAX}
                value={bcValues.brightness}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (rightDrawActive) setRightView((r) => ({ ...r, brightness: v }))
                  else setBrightness(v)
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, color: 'var(--text-muted)' }}>
              Contrast {bcValues.contrast}%
              <input
                type="range"
                min={CONTRAST_MIN}
                max={CONTRAST_MAX}
                value={bcValues.contrast}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (rightDrawActive) setRightView((r) => ({ ...r, contrast: v }))
                  else setContrast(v)
                }}
              />
            </label>
            <button type="button"
              className="btn"
              onClick={() => {
                if (rightDrawActive) setRightView((r) => ({ ...r, brightness: BRIGHTNESS_DEFAULT, contrast: CONTRAST_DEFAULT }))
                else resetBrightnessContrast()
              }}
              style={{ alignSelf: 'flex-start' }}
            >
              Reset
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0 }}>
      {/* Identity only (badge, patient, file); the tools are on the stage itself (guide §4). */}
      <div style={{ height: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '0 16px', flex: 'none', overflowX: 'auto' }}>
        {selectedRecording && badge ? (
          <>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: badge.color, color: '#fff', flex: 'none' }}>
              {badge.label}
            </span>
            <span style={{ fontSize: 16, fontWeight: 600, flex: 'none' }}>{patient?.name ?? <Masked text={selectedRecording.fileName} />}</span>
            <span style={{ fontSize: 13, color: 'var(--text-muted)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {patient ? <Masked text={selectedRecording.fileName} /> : ''}
            </span>
            {playbackLoading ? <span style={{ fontSize: 13, color: 'var(--text-muted)', flex: 'none' }}>Preparing…</span> : null}
          </>
        ) : (
          <span style={{ fontSize: 15, color: 'var(--text-muted)' }}>No recording selected</span>
        )}
      </div>

      {playQueue ? (
        <PlayAllBanner
          playlistName={playQueue.playlistName}
          position={playQueue.index + 1}
          total={playQueue.items.length}
          dwellLeft={isImage ? dwellLeft : null}
          onPrev={() => playQueuePrev()}
          onNext={() => playQueueNext()}
          onStop={stopPlayAll}
        />
      ) : null}

      {/* Always here, so the video is never remounted: the compare area's full screen (D8). */}
      <div
        ref={playerAreaRef}
        style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, background: fullscreenOf === 'compare' ? 'var(--bg-app)' : undefined, ...(fullscreenOf === 'compare' ? FULL_SCREEN_AREA : {}) }}
      >
      {compareOpen ? (
        <CompareToolbar
          linked={compareLinked}
          hasRight={!!compareRecording}
          status={compareStatusText(compareLinked, compareOffset, compareActivePane, !compareRecording || linkApplies(selectedRecording?.kind, compareRecording.kind))}
          onToggleLink={toggleLink}
          onSwap={swapCompare}
          hasLeft={!!selectedRecording}
          zoomOn={magnifierOn}
          onZoom={magnifierAction}
          brightness={fullscreenOf === 'stage' ? null : brightnessControl(true)}
          drawOn={drawMode}
          onDraw={toggleDrawMode}
          canCapture={rightDrawActive || !!playbackPath}
          onCapture={captureFrame}
          canCaptureBoth={!!playbackPath && !!compareRecording}
          onCaptureBoth={saveCombinedComparePng}
          onClose={toggleCompare}
        />
      ) : null}

      <div style={{ flex: 1, display: 'flex', gap: 8, minHeight: 0, minWidth: 0, padding: '0 16px' }}>
        {/* The same elements with and without compare, so the video is never remounted. */}
        <div
          className={compareOpen ? `cmp-pane${compareActivePane === 0 ? ' is-active' : ''}${compareLinked ? '' : ' is-unlinked'}` : 'stage-frame'}
          role={compareOpen ? 'group' : undefined}
          aria-label={compareOpen ? (compareActivePane === 0 ? 'Left side (active)' : 'Left side') : undefined}
          // Guide §7: "Click a side" makes it active (its header and edges count too).
          onMouseDown={compareOpen ? () => setCompareActivePane(0) : undefined}
        >
        {compareOpen ? <ComparePaneHeader recording={selectedRecording} side="Left" active={!compareLinked && compareActivePane === 0} /> : null}
        <div
          ref={stageContainerRef}
          className={`stage-surface${compareOpen ? ' cmp-surface' : ''}`}
          style={{
            flex: 1,
            background: '#000',
            position: 'relative',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 0,
            minWidth: 0,
            ...(fullscreenOf === 'stage' ? FULL_SCREEN_AREA : {})
          }}
          onMouseDown={onStageMouseDown}
          onMouseMove={onStageMouseMove}
          onMouseUp={onStageMouseUp}
          onMouseLeave={onStageMouseLeave}
          onContextMenu={onStageContextMenu}
          onDoubleClick={() => {
            // Not in draw mode or zoom mode, where quick clicks draw or zoom.
            if (!drawMode && !zoomMode) void toggleFullscreen()
          }}
        >
          {selectedRecording ? (
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: 'center center',
                position: 'relative',
                cursor: drawMode
                  ? tool === 'eraser'
                    ? 'cell'
                    : 'crosshair'
                  : zoomMode
                    ? spaceHeld && zoom > ZOOM_MIN
                      ? 'grab'
                      : 'zoom-in'
                    : zoom > ZOOM_MIN
                      ? 'grab'
                      : 'default'
              }}
            >
              {playbackPath && mediaFailed ? (
                <div role="alert" style={{ color: 'var(--text-muted)', textAlign: 'center' }}>
                  <div>Couldn&rsquo;t show this recording. The file may have been moved, or is damaged.</div>
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 10 }}
                    onClick={retryMedia}
                  >
                    Try again
                  </button>
                </div>
              ) : playbackPath && isImage ? (
                <img
                  ref={imgRef}
                  src={picture.src ?? undefined}
                  alt={mask(selectedRecording.fileName)}
                  draggable={false}
                  onLoad={(e) => {
                    setMediaSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                    picture.onLoad()
                  }}
                  onError={() => {
                    // The clean copy of a drawn-on picture failing only falls back to the file itself.
                    if (!picture.onError()) onMediaFailed()
                  }}
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', filter: picture.filter }}
                />
              ) : playbackPath && isOther ? (
                <UnpreviewablePlaceholder />
              ) : playbackPath ? (
                <video
                  ref={videoRef}
                  src={toFileUrl(playbackPath)}
                  loop={loop}
                  style={{ maxWidth: '100%', maxHeight: '100%', filter: filterCss }}
                  onPlay={() => {
                    endByHandRef.current = false
                    setPlaying(true)
                  }}
                  onSeeking={(e) => {
                    const el = e.currentTarget
                    endByHandRef.current = seekedByHand(el.paused, el.currentTime, el.duration)
                  }}
                  onPause={() => setPlaying(false)}
                  onError={onMediaFailed}
                  onLoadedMetadata={(e) => handleLoadedMetadata(e.currentTarget.duration, e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
                  onTimeUpdate={(e) => syncFrame(e.currentTarget.currentTime)}
                  onSeeked={(e) => syncFrame(e.currentTarget.currentTime)}
                  onEnded={() => {
                    // The native `loop` attribute already keeps "ended" from firing while Repeat is on.
                    const action = endedAction({
                      repeat: loop,
                      mode: settings.afterVideoEndsMode,
                      inQueue: !!playQueue,
                      compareOpen,
                      byHand: endByHandRef.current
                    })
                    if (action === 'replay') {
                      seekTo(0)
                      if (videoRef.current) playReported(videoRef.current)
                    } else if (action !== 'none') advance(action)
                  }}
                />
              ) : playbackError ? (
                <div role="alert" style={{ color: 'var(--text-muted)', maxWidth: 480, textAlign: 'center', overflowWrap: 'anywhere' }}>
                  <div>Couldn't prepare this recording: {mask(playbackError)}</div>
                  <button type="button" style={{ marginTop: 10 }} onClick={retryMedia}>
                    Try again
                  </button>
                </div>
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>Preparing video…</div>
              )}

              {mediaSize && !mediaFailed ? <DrawingLayer shapes={liveShapes} mediaW={mediaSize.w} mediaH={mediaSize.h} now={Date.now()} box={{ width: fitW, height: fitH }} /> : null}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 15 }}>Select a recording from the left to begin.</div>
          )}

          {drawingsUnread && selectedRecording ? <DrawingsUnreadNote onRetry={() => void useAppStore.getState().loadAnnotation(selectedRecording.id)} /> : null}

          {textEditor && editorPlace ? (
            <div style={{ position: 'absolute', left: editorPlace.x, top: editorPlace.y, transform: labelEditorShift(textEditor.value, editorPlace.fontPx), zIndex: 20 }}>
              <textarea
                autoFocus
                rows={textLines(textEditor.value).length}
                aria-label="Label text"
                value={textEditor.value}
                onChange={(e) => setTextEditor({ ...textEditor, value: e.target.value })}
                onBlur={commitText}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    commitText()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    cancelText()
                  }
                }}
                style={{
                  fontFamily: 'Consolas, monospace',
                  fontSize: editorPlace.fontPx,
                  lineHeight: TEXT_LINE_HEIGHT,
                  color: textEditor.color,
                  background: textEditor.bg ?? 'transparent',
                  border: '1px dashed var(--border)',
                  padding: '2px 4px',
                  minWidth: 80,
                  resize: 'none'
                }}
              />
            </div>
          ) : null}

          {drawMode && selectedRecording ? (
            <div
              ref={drawToolbarRef}
              style={{ display: 'contents' }}
              onMouseDown={stopToStage}
              onDoubleClick={stopToStage}
              onContextMenu={stopToStage}
            >
              <DrawToolbar
                tool={tool}
                groupLastUsed={groupLastUsed}
                onSelectTool={selectTool}
                openMenu={drawMenu}
                onSetMenu={setDrawMenu}
                mini={toolbarMini}
                onToggleMini={() => {
                  setToolbarMini((v) => !v)
                  setDrawMenu(null)
                }}
                color={color}
                onSetColor={setColor}
                widthPreset={widthPreset}
                onSetWidthPreset={setWidthPreset}
                textSizePreset={textSizePreset}
                onSetTextSizePreset={setTextSizePreset}
                textBg={textBgOn}
                onToggleTextBg={() => setTextBgOn((v) => !v)}
                onClearAll={activeClearAll}
                canUndo={rightDrawActive ? !!compareSide?.canUndo : undoStack.length > 0}
                canRedo={rightDrawActive ? !!compareSide?.canRedo : redoStack.length > 0}
                onUndo={activeUndo}
                onRedo={activeRedo}
                canSave={rightDrawActive ? true : !!playbackPath}
                onSave={activeSave}
                pendingSavedEdits={pendingSavedEdits}
                onClose={exitDrawMode}
                live={projectorOpen}
              />
            </div>
          ) : null}

          {flashKey ? <div key={flashKey} className="capture-flash" aria-hidden="true" /> : null}

          {leavePrompt ? (
            <LeaveDrawingsDialog
              saving={leaveSaving}
              closing={leavePrompt.reason === 'close'}
              summary={unsavedSummary.replace(/ — click to edit$/, '.')}
              onCancel={() => {
                const wasClosing = leavePrompt.reason === 'close'
                setLeavePrompt(null)
                // Play all can't continue past unsaved drawings without a choice: stop it, and say so.
                if (!wasClosing && useAppStore.getState().playQueue) {
                  useAppStore.getState().stopPlayAll()
                  showToast('Play all stopped — your drawings are still here.')
                }
              }}
              onDiscard={() => {
                const { proceed } = leavePrompt
                discardedLeftRef.current = true
                if (textEditor) cancelledTextIdRef.current = textEditor.id
                setLeavePrompt(null)
                proceed()
              }}
              onSave={() => {
                if (textEditor) commitText()
                setLeaveSaving(true)
                // Let a just-committed label land in state before compositing.
                setTimeout(() => {
                  const save = saveAnnotatedFrameRef.current
                  if (!save) {
                    setLeaveSaving(false)
                    return
                  }
                  save((ok) => {
                    setLeaveSaving(false)
                    if (!ok) return // stay here; the toast says why
                    // The newest request: closing the app may have replaced the first one meanwhile (N89).
                    const { proceed } = leavePromptRef.current ?? leavePrompt
                    setLeavePrompt(null)
                    proceed()
                  })
                })
              }}
            />
          ) : null}

          {saveConflict ? (
            <SaveConflictDialog
              saving={conflictSaving}
              onCancel={() => {
                const { onDone } = saveConflict
                setSaveConflict(null)
                onDone?.(false)
              }}
              onSaveAsNew={() => {
                const { saveAsNew, onDone } = saveConflict
                setConflictSaving(true)
                saveAsNew()
                  .then(() => {
                    setSaveConflict(null)
                    // From the leave prompt: the drawings are kept in the copy, so this counts as saved.
                    onDone?.(true)
                  })
                  .catch((err) => showToast(`Could not save as a new picture: ${cleanIpcError(err)}`))
                  .finally(() => setConflictSaving(false))
              }}
            />
          ) : null}

          {!drawMode && selectedRecording && unsavedChangeCount > 0 ? (
            <div
              ref={postCloseBoxRef}
              onMouseDown={stopToStage}
              onDoubleClick={stopToStage}
              onContextMenu={stopToStage}
              role="group"
              aria-label={pendingSavedEdits > 0 ? 'Unsaved drawing changes' : 'Drawings on screen'}
              style={{
                position: 'absolute',
                left: 6,
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 15,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                padding: 3,
                borderRadius: 10,
                background: 'rgba(14,22,33,.85)',
                border: '1px solid rgba(255,255,255,.14)',
                cursor: 'default'
              }}
            >
              <button
                type="button"
                className="draw-tb-btn"
                onClick={() => setDrawMode(true)}
                title={unsavedSummary}
                aria-label={unsavedSummary}
                style={{ position: 'relative', width: 34, height: 34, padding: 0, borderRadius: 7, border: 0, color: '#5cc3dc', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3" />
                </svg>
                <span
                  style={{
                    position: 'absolute',
                    top: -4,
                    right: -4,
                    minWidth: 16,
                    height: 16,
                    padding: '0 4px',
                    boxSizing: 'border-box',
                    borderRadius: 8,
                    background: '#1f7f99',
                    color: '#fff',
                    font: '700 10px/16px system-ui, sans-serif',
                    textAlign: 'center'
                  }}
                >
                  {unsavedChangeCount}
                </span>
              </button>
              <button
                type="button"
                className="draw-tb-btn"
                onClick={() => saveAnnotatedFrame()}
                disabled={!playbackPath}
                title={pendingSavedEdits > 0 ? 'Save frame with drawings (Ctrl+S) — includes changes to saved drawings' : 'Save frame with drawings (Ctrl+S)'}
                aria-label={pendingSavedEdits > 0 ? 'Save frame with drawings (unsaved changes)' : 'Save frame with drawings'}
                style={{ width: 34, height: 30, padding: 0, borderRadius: 7, border: 0, color: '#7fe0a8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7" />
                </svg>
              </button>
              <button
                type="button"
                className="draw-tb-btn"
                onClick={clearUnsavedShapes}
                disabled={unsavedShapes.length === 0}
                title={unsavedShapes.length === 0 ? 'Nothing new to clear — open draw mode to change saved drawings' : 'Clear drawings'}
                aria-label="Clear drawings"
                style={{ width: 34, height: 30, padding: 0, borderRadius: 7, border: 0, color: '#f08a7e', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                </svg>
              </button>
            </div>
          ) : null}

          {selectedRecording ? (
            <div style={{ position: 'absolute', top: 10, left: overlayLeft, display: 'flex', flexDirection: 'column', gap: 4, pointerEvents: 'none', zIndex: 15 }}>
              {infoLine ? <div className="stage-info">{infoLine}</div> : null}
              {autoLeft !== null ? <div className="stage-info">Next file in {Math.ceil(autoLeft)}s</div> : null}
              {zoom > ZOOM_MIN ? (
                <div
                  data-stage-overlay=""
                  onMouseDown={stopToStage}
                  onDoubleClick={stopToStage}
                  onContextMenu={stopToStage}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto' }}
                >
                  <span className="stage-info">Zoom</span>
                  <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => zoomBy(-ZOOM_STEP)} title="Zoom out" aria-label="Zoom out">
                    −
                  </button>
                  <span className="stage-info" style={{ width: 44, textAlign: 'center' }}>
                    {Math.round(zoom * 100)}%
                  </span>
                  <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => zoomBy(ZOOM_STEP)} disabled={zoom >= ZOOM_MAX} title="Zoom in" aria-label="Zoom in">
                    +
                  </button>
                  <button type="button" className="icon-btn" style={{ width: 24, height: 24, fontSize: 10 }} onClick={resetZoom} title="Back to 100%" aria-label="Back to 100%">
                    1:1
                  </button>
                </div>
              ) : compareOpen ? null : (
                <div className="stage-info">Zoom 100%</div>
              )}
            </div>
          ) : null}

          {compareOpen && selectedRecording && !isImage ? (
            <div className="cmp-time" style={{ left: overlayLeft }}>
              {formatTime(currentTime)} / {formatTime(duration)}
            </div>
          ) : null}

          {zoomMode && selectedRecording ? (
            <div className="zoom-help" role="status">
              Click to zoom in · drag a box to fill the screen · hold Space and drag to move · right-click to zoom out · Esc to finish
            </div>
          ) : null}

          {zoomBox ? (
            <div
              className="zoom-box"
              aria-hidden="true"
              style={{
                left: Math.min(zoomBox.x0, zoomBox.x1),
                top: Math.min(zoomBox.y0, zoomBox.y1),
                width: Math.abs(zoomBox.x1 - zoomBox.x0),
                height: Math.abs(zoomBox.y1 - zoomBox.y0)
              }}
            />
          ) : null}

          {minimap ? (
            <div
              data-stage-overlay=""
              className="zoom-map"
              role="group"
              tabIndex={0}
              aria-label={`Visible part of the picture at ${Math.round(zoom * 100)}%; click, drag or use the arrow keys here to move`}
              title="Click, drag or use the arrow keys to move"
              onKeyDown={(e) => {
                if (panMapByKey(e.key)) {
                  e.preventDefault()
                  e.stopPropagation()
                }
              }}
              style={{ left: overlayLeft, bottom: compareOpen ? 34 : undefined, width: minimap.w, height: minimap.h }}
              onMouseDown={stopToStage}
              onDoubleClick={stopToStage}
              onContextMenu={(e) => {
                e.stopPropagation()
                e.preventDefault()
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                minimapDragRef.current = true
                e.currentTarget.setPointerCapture(e.pointerId)
                panToMapEvent(e)
              }}
              onPointerMove={(e) => {
                if (minimapDragRef.current) panToMapEvent(e)
              }}
              onPointerUp={(e) => {
                minimapDragRef.current = false
                if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
              }}
              onPointerCancel={() => {
                minimapDragRef.current = false
              }}
            >
              <div
                className="zoom-map-view"
                style={{ left: `${minimap.rect.x * 100}%`, top: `${minimap.rect.y * 100}%`, width: `${minimap.rect.w * 100}%`, height: `${minimap.rect.h * 100}%` }}
              />
            </div>
          ) : null}

          {selectedRecording && showStageTools ? (
            <div
              data-stage-overlay=""
              role="group"
              aria-label="Stage tools"
              className={`stage-tools${bcOpen ? ' is-open' : ''}`}
              onMouseDown={stopToStage}
              onDoubleClick={stopToStage}
              onContextMenu={stopToStage}
            >
              <button
                type="button"
                className={`stage-tool${magnifierOn ? ' is-on' : ''}`}
                onClick={magnifierAction}
                aria-label="Zoom (Z)"
                title="Zoom (Z)"
                aria-pressed={magnifierOn}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M21 21l-5-5M11 8v6M8 11h6" />
                </svg>
              </button>
              <button
                type="button"
                className={`stage-tool${compareOpen ? ' is-on' : ''}`}
                onClick={toggleCompare}
                aria-label="Compare (Ctrl+D)"
                title="Compare (Ctrl+D)"
                aria-pressed={compareOpen}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="8" height="16" rx="1.5" />
                  <rect x="13" y="4" width="8" height="16" rx="1.5" />
                </svg>
              </button>
              <button
                type="button"
                className={`stage-tool${drawMode ? ' is-on' : ''}`}
                onClick={toggleDrawMode}
                aria-label="Draw (D)"
                title="Draw (D)"
                aria-pressed={drawMode}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3" />
                </svg>
              </button>
              <button type="button" className="stage-tool" onClick={captureFrame} disabled={!playbackPath} aria-label="Save frame (C)" title="Save frame (C)">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
              {brightnessControl(false)}
              <button
                type="button"
                className={`stage-tool${isFullscreen ? ' is-on' : ''}`}
                onClick={() => void toggleFullscreen()}
                aria-label="Full screen (F)"
                title={isFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
                aria-pressed={isFullscreen}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
                </svg>
              </button>
            </div>
          ) : null}
        </div>
        </div>

        {compareOpen ? (
          <ComparePanel
            ref={comparePanelRef}
            linked={compareLinked}
            activePane={compareActivePane}
            mainCurrentTime={currentTime}
            mainPlaying={playing}
            drawMode={drawMode}
            drawSettings={{ tool, color, strokeWidthPx, textSizePx, textBg: textBgOn }}
            onStateChange={setCompareSide}
            view={rightView}
            onViewChange={setRightView}
            onMirrorChange={() => {
              if (projectorOpenRef.current) setCompareMirrorTick((n) => n + 1)
            }}
          />
        ) : null}
      </div>

      <Transport
        fileId={selectedRecording?.id ?? null}
        playing={playing}
        onTogglePlay={togglePlay}
        currentTime={isImage ? 0 : currentTime}
        duration={isImage ? 0 : duration}
        onSeek={seekTo}
        loop={loop}
        onToggleLoop={toggleRepeat}
        marks={isImage ? [] : marks}
        disabled={!selectedRecording || !playbackPath}
        isImage={isImage}
        onPrevFile={stepTargets.prev ? () => stepFile('prev') : null}
        onNextFile={stepTargets.next ? () => stepFile('next') : null}
      />
      </div>
    </div>
  )
}
