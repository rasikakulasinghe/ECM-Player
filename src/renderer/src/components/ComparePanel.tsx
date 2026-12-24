import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { hevcSupported } from '../lib/hevcSupport'
import { applyPlaybackSpeed } from '../lib/projectorMirror'
import type { Annotation, AnnotationView, Shape } from '@shared/types'
import { useAppStore } from '../state/store'
import { linkApplies, planLinkedFollow, rightVideoLoops } from '../lib/compareRules'
import { toFileUrl } from '../lib/fileUrl'
import { maskForDisplay } from '../lib/usePatientMask'
import { DrawingLayer, TEXT_LINE_HEIGHT, labelEditorShift, textLines } from '../lib/drawingShapes'
import { computeFitScale } from '../lib/drawingEngine'
import { annotationAfterLoad } from '../lib/annotationAfterLoad'
import { registerSidePlace } from '../lib/sidePlaces'
import { savedDrawingsFor } from '../lib/frameCapture'
import { frameAt } from '../lib/fileStep'
import { isPlayFailure } from '../lib/resumeThrottle'
import DrawingsUnreadNote from './DrawingsUnreadNote'
import { useSideDrawing, type SideDrawingSettings } from '../lib/useSideDrawing'
import { registerDrawingSide } from '../lib/drawingHandoff'
import { parseSavedShapes, unsavedDrawingCount } from '../lib/annotationDiff'
import { adoptedAnnotation, mayAdopt, tokenAfterRead, tokenAfterSave, tokenFor } from '../lib/annotationToken'
import { useShownPicture } from '../lib/useShownPicture'
import { DEFAULT_SIDE_VIEW, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, limitPan, savedViewToTake, zoomAt, type SideView } from '../lib/sideView'
import { formatTime, stageInfoLine } from '../lib/playerChrome'
import { ComparePaneHeader } from './CompareToolbar'
import { mediaDisplayScale, panToMedia } from '../lib/projectorPan'
import { whenOwned } from '../lib/projectorMirror'

export interface ComparePanelCaptureSource {
  el: HTMLVideoElement | HTMLImageElement
  width: number
  height: number
  /** The filter `el` is shown under. */
  filter: string
  /** 0 for an image-kind recording, which has no time axis. */
  currentTime: number
  /**
   * Saved drawings to draw over `el` to get the picture as saved: set while this side shows an annotated
   * picture's clean base, so C saves the same picture in and out of draw mode (F67).
   */
  burnedShapes?: Shape[]
}

export interface ComparePanelHandle {
  /** The compare pane's current frame source, or null when there's nothing ready to capture. */
  getCaptureSource(): ComparePanelCaptureSource | null
  /** This side's own drawings (guide §7 "Each side keeps its own drawings"); a label being typed is committed first. */
  takeShapes(): Shape[]
  /** The same, read-only (a label being typed is included but not committed) -- for the Both capture. */
  peekShapes(): Shape[]
  /** Time and live drawings for the projector mirror (read on demand, not kept in Stage state). */
  getMirror(): { time: number; playing: boolean; shapes: Shape[]; baseImagePath: string | null; burnedShapeIds?: string[]; viewInFile?: boolean; view: SideView }
  /** The saved annotation of the picture on this side (null for videos and un-annotated pictures). */
  getAnnotation(): Annotation | null
  /** This side's version token for `recordingId` (sent with an in-place save); null when none is known. */
  getToken(recordingId: number): string | null
  /** This picture's saved drawings could not be read: it must not be saved as if it had none (N93). */
  drawingsUnread(): boolean
  /**
   * After this side's in-place save: takes `savedShapesJson` as burned in straight away (and
   * `updatedAt`, the save result's version token, so a quick second save isn't refused), then re-reads the annotation.
   */
  reloadAnnotation(savedShapesJson: string, updatedAt: string | undefined, view: AnnotationView): void
  /**
   * The picture shown here was saved elsewhere (the other side, or a "Save as new picture" that
   * moved this side's edits into a copy): this layer becomes `saved`'s shapes and brightness, history cleared,
   * and its version token becomes `saved.updatedAt`. Without `force`, only when this side has
   * no unsaved drawings (otherwise it keeps its layer and old token, so its next save is refused).
   * True when adopted.
   */
  adoptSaved(recordingId: number, saved: { shapesJson: string; updatedAt: string; view?: AnnotationView | null }, force?: boolean): boolean
  undo(): void
  redo(): void
  /** False when there was nothing to clear. */
  clear(): boolean
  /** These drawings were saved as a new file: unsaved again only once they change. */
  markSaved(shapes: readonly Shape[]): void
  /** Esc: cancels a label being typed on this side; true when there was one. */
  cancelText(): boolean
  /** A label is being typed or edited on this side (not cancelled). */
  hasTextDraft(): boolean
  /** Keys acting on this side while it is active (F66); each does nothing for a picture. */
  togglePlay(): void
  /** Steps `frames` frames (paused), within the video. */
  stepFrames(frames: number): void
  /** Jumps `seconds` (paused or playing), within the video. */
  seekBy(seconds: number): void
  /** S: pause and back to the start. */
  stop(): void
  /** This side's frame now, read from the video itself. */
  currentFrame(): number
}

/** What the main stage needs to know about this side (toolbar state, projector mirror). */
export interface CompareSideState {
  canUndo: boolean
  canRedo: boolean
  unsavedCount: number
}

interface ComparePanelProps {
  /** Whether this pane's playback follows the main stage's, at the kept time offset. */
  linked: boolean
  /** Which pane ("C" without Shift) and keyboard focus (`[`/`]`) currently target: 0 = main stage, 1 = this pane. */
  activePane: 0 | 1
  mainCurrentTime: number
  mainPlaying: boolean
  /** The main stage's draw mode and toolbar choices: drawing here uses the same tools. */
  drawMode: boolean
  drawSettings: SideDrawingSettings
  onStateChange: (state: CompareSideState) => void
  /** This side's magnifier and sun (owned by the main stage, which routes Z / Esc / the Brightness popover here while this side is active). */
  view: SideView
  onViewChange: (update: (v: SideView) => SideView) => void
  /** Called when the projector mirror (time or live drawings) needs a refresh; read the values with `getMirror()`. */
  onMirrorChange: () => void
  /** Try again was clicked after a failed load: the projector tries again too. */
  onRetry: () => void
}

const ComparePanel = forwardRef<ComparePanelHandle, ComparePanelProps>(function ComparePanel(
  { linked, activePane, mainCurrentTime, mainPlaying, drawMode, drawSettings, onStateChange, view, onViewChange, onMirrorChange, onRetry },
  ref
) {
  const compareRecording = useAppStore((s) => s.compareRecording)
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const compareOffset = useAppStore((s) => s.compareOffset)
  const openCompareChooser = useAppStore((s) => s.openCompareChooser)
  const setCompareActivePane = useAppStore((s) => s.setCompareActivePane)

  const [playbackPath, setPlaybackPath] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  useEffect(() => useAppStore.setState({ compareLoadFailed: loadError }), [loadError])
  /** Counts Try again after a failed load (N101). */
  const [tries, setTries] = useState(0)
  // F95: the right video's own play state, for its Play / Pause button.
  const [playing, setPlaying] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number } | null>(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const drawing = useSideDrawing(compareRecording?.id ?? null, () => viewRef.current)
  // Swap snapshots this side's layer to hand it to the left (guide §7); the ref keeps the getter current.
  const snapshotRef = useRef(drawing.snapshot)
  snapshotRef.current = drawing.snapshot
  useEffect(() => {
    registerDrawingSide('right', () => snapshotRef.current())
    return () => registerDrawingSide('right', null)
  }, [])
  // Pan (outside draw mode, while zoomed): pointer start and the pan it started from.
  const panDragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  const onViewChangeRef = useRef(onViewChange)
  onViewChangeRef.current = onViewChange
  const canDraw = drawMode && activePane === 1 && !!mediaSize

  // An annotated picture re-opens its saved drawings (like the main stage, AD-10).
  const [annotation, setAnnotation] = useState<Annotation | null>(null)
  const annotationRef = useRef(annotation)
  annotationRef.current = annotation
  /** Its saved drawings could not be read (N93). */
  const [drawingsUnread, setDrawingsUnread] = useState(false)
  const annotationReqRef = useRef(0)
  const loadAnnotation = useCallback((rec: { id: number; kind: string } | null) => {
    const req = ++annotationReqRef.current
    if (!rec || rec.kind !== 'image') {
      setAnnotation(null)
      return
    }
    void window.api.annotations
      .get(rec.id)
      .then(
        (a) => ({ ok: true as const, annotation: a && a.recordingId === rec.id ? a : null }),
        () => ({ ok: false as const })
      )
      .then((read) => {
        const next = annotationAfterLoad(annotationRef.current, rec.id, read, req === annotationReqRef.current)
        if (next === undefined) return
        setAnnotation(next)
        setDrawingsUnread(!read.ok)
      })
  }, [])
  // Reset with the layer by `useSideDrawing`, which takes the one Swap handed over (N87).
  const tokenRef = drawing.tokenRef
  useEffect(() => {
    setAnnotation(null)
    annotationRef.current = null
    setDrawingsUnread(false)
    setViewSeededFor(null)
    loadAnnotation(compareRecording)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareRecording?.id, compareRecording?.kind, loadAnnotation])
  // Ids/content of the shapes burned into the annotated file on disk.
  const savedById = useMemo(() => parseSavedShapes(annotation?.shapesJson), [annotation])
  // The recording whose saved brightness/contrast this side has taken (once per recording, D9).
  const [viewSeededFor, setViewSeededFor] = useState<number | null>(null)
  useEffect(() => {
    if (annotation && annotation.recordingId === compareRecording?.id) {
      tokenRef.current = tokenAfterRead(tokenRef.current, annotation)
      drawing.seed([...savedById.values()])
      // D9: re-editing starts from the brightness/contrast baked into the saved picture.
      const saved = savedViewToTake(viewSeededFor, annotation)
      setViewSeededFor(annotation.recordingId)
      if (saved) onViewChangeRef.current((v) => ({ ...v, brightness: saved.brightness, contrast: saved.contrast }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annotation])
  // While drawing on an annotated picture, or at another brightness than its saved one: its pristine base
  // with every shape; otherwise the annotated file with only the shapes not yet burned into it.
  const picture = useShownPicture({
    recordingId: compareRecording?.id ?? null,
    fileSrc: compareRecording?.kind === 'image' && playbackPath ? toFileUrl(playbackPath, thumbVersion) : null,
    annotation,
    viewSeededFor,
    drawing: drawMode && activePane === 1,
    view,
    version: thumbVersion
  })
  const shapesOver = (base: boolean): Shape[] => (base ? drawing.shapes : drawing.shapes.filter((sh) => !savedById.has(sh.id)))
  const shownShapes = shapesOver(picture.showsBase)
  const unsavedCount = useMemo(
    () => unsavedDrawingCount(drawing.shapes, drawing.saved, savedById, null),
    [drawing.shapes, drawing.saved, savedById]
  )

  // Swap hands this side a start time (guide §7: each side stays where it was).
  // N132: these loads follow the recording put here, not a change of its details such as the study type.
  const loadSeq = useAppStore((s) => s.compareLoadSeq)
  const startTimeRef = useRef<number | null>(null)
  useEffect(() => {
    startTimeRef.current = useAppStore.getState().compareStartTime
    if (startTimeRef.current !== null) useAppStore.setState({ compareStartTime: null })
  }, [compareRecording?.id, loadSeq])

  // Leaving draw mode abandons a stroke or label in progress (like the main stage).
  useEffect(() => {
    if (!drawMode) drawing.cancelInProgress()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawMode])

  // A label being edited is hidden under its editor (like the main stage).
  const editingId = drawing.textDraft?.editing?.id ?? null
  const live = (shapes: Shape[]): Shape[] => [...shapes.filter((sh) => sh.id !== editingId), ...drawing.laser, ...(drawing.inProgress ? [drawing.inProgress] : [])]
  const liveShapes = live(shownShapes)
  // Toolbar state: only when it actually changes (Stage re-renders on it).
  useEffect(() => {
    onStateChange({ canUndo: drawing.canUndo, canRedo: drawing.canRedo, unsavedCount })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing.canUndo, drawing.canRedo, unsavedCount])
  // What the Discard prompt counts: unsaved shapes plus a label being typed (T39).
  const rightUnsaved = unsavedDrawingCount(drawing.shapes, drawing.saved, savedById, drawing.textDraft)
  useEffect(() => {
    useAppStore.setState({ compareRightUnsaved: rightUnsaved })
  }, [rightUnsaved])
  // The projector mirror: no Stage state, just a nudge.
  const baseImagePath = picture.wantsBase && annotation ? annotation.basePath : null
  // The recording this side's time, drawings and view belong to: it catches up with a new one in the
  // same update that resets them, so the projector never gets the old file's under the new id.
  const [mirrorOwnerId, setMirrorOwnerId] = useState<number | null>(null)
  type Mirrored = { time: number; shapes: Shape[]; baseImagePath: string | null; burnedShapeIds?: string[]; viewInFile?: boolean; view: SideView }
  const mirrorRef = useRef<Mirrored>({ time: 0, shapes: [], baseImagePath: null, view })
  mirrorRef.current = whenOwned<Mirrored>(
    mirrorOwnerId,
    compareRecording?.id ?? null,
    () => ({ time: currentTime, shapes: live(shapesOver(picture.wantsBase)), viewInFile: picture.viewInFile, baseImagePath, burnedShapeIds: baseImagePath ? [...savedById.keys()] : undefined, view }),
    { time: 0, shapes: [], baseImagePath: null, view: DEFAULT_SIDE_VIEW }
  )
  // Where this side stands, for Swap (N102).
  useEffect(() => {
    registerSidePlace('right', () => {
      const el = videoRef.current
      return { live: el && el.readyState > 0 ? el.currentTime : null, pending: startTimeRef.current }
    })
    return () => registerSidePlace('right', null)
  }, [])
  useEffect(() => {
    onMirrorChange()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime, drawing.shapes, drawing.laser, drawing.inProgress, baseImagePath, picture.viewInFile, editingId, savedById, view, mediaSize, mirrorOwnerId])
  useEffect(() => () => useAppStore.setState({ compareRightUnsaved: 0, compareLoadFailed: false }), [])
  const limitedRef = useRef((v: SideView): SideView => v)
  // The mirrored pan (media px) depends on this surface's size: re-push when it resizes on its own.
  const hasMirrorSurface = !!playbackPath && !!compareRecording && !loadError
  useEffect(() => {
    const el = surfaceRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      onViewChangeRef.current((v) => limitedRef.current(v))
      onMirrorChange()
      // F76: the label editor is placed for the size it opened at -- a resize commits it, as a zoom does.
      commitDraftRef.current()
    })
    observer.observe(el)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMirrorSurface])

  const commitDraftRef = useRef(() => {})
  commitDraftRef.current = () => {
    if (drawing.textDraft) drawing.commitText()
  }

  const mainKind = useAppStore((st) => st.selectedRecording?.kind)
  // Both sides must be videos for linking to do anything (E-87).
  const linkActive = linked && linkApplies(mainKind, compareRecording?.kind)
  const repeat = useAppStore((st) => st.repeat)
  const speed = useAppStore((st) => st.settings.playbackSpeed)
  useEffect(() => applyPlaybackSpeed(videoRef.current, speed), [speed, playbackPath])

  useEffect(() => {
    setMirrorOwnerId(compareRecording?.id ?? null)
    setPlaybackPath(null)
    setLoadError(false)
    setPlaying(false)
    setCurrentTime(0)
    setDuration(0)
    setMediaSize(null)
    if (!compareRecording) return
    if (compareRecording.kind === 'image') {
      setPlaybackPath(compareRecording.filePath)
      return
    }
    // A fast switch must not show the previous recording's video under the new id.
    let cancelled = false
    // Abortable: changing the right-side recording stops a transcode nobody waits for any more.
    const token = crypto.randomUUID()
    window.api.playback
      .preview(compareRecording.id, token, hevcSupported())
      .then((result) => {
        if (!cancelled) setPlaybackPath(result.path)
      })
      .catch(() => {
        if (!cancelled) setLoadError(true)
      })
    return () => {
      cancelled = true
      window.api.playback.cancelPreview(token)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareRecording?.id, loadSeq, tries])

  /** A time inside the video (F95: never past its end). */
  function clampTime(el: HTMLVideoElement, t: number): number {
    const end = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : t
    return Math.max(0, Math.min(end, t))
  }

  function step(delta: number): void {
    const el = videoRef.current
    if (!el || !compareRecording?.fps) return
    el.pause()
    const { fps, frameCount } = compareRecording
    const wanted = clampTime(el, el.currentTime + delta / fps)
    el.currentTime = frameCount ? Math.min(wanted, (frameCount - 1) / fps) : wanted
  }

  function togglePlay(): void {
    const el = videoRef.current
    if (!el) return
    if (el.paused)
      el.play().catch((err: unknown) => {
        setPlaying(false)
        if (isPlayFailure(err)) useAppStore.getState().showToast('Could not play this video.')
      })
    else el.pause()
  }

  // Link-sync: while linked, this side stays at left + offset and plays along; outside its own range
  // it holds its first or last frame.
  useEffect(() => {
    if (!linkActive) return
    const el = videoRef.current
    if (!el || !Number.isFinite(duration) || !duration) return
    const plan = planLinkedFollow({
      leftTime: mainCurrentTime,
      leftPlaying: mainPlaying,
      offset: compareOffset,
      rightDuration: duration,
      rightTime: el.currentTime,
      rightPaused: el.paused,
      rightEnded: el.ended
    })
    if (plan.seekTo !== null) el.currentTime = plan.seekTo
    if (plan.play === true) void el.play().catch(() => undefined)
    else if (plan.play === false) el.pause()
  }, [linkActive, mainCurrentTime, mainPlaying, compareOffset, duration])

  useImperativeHandle(
    ref,
    () => ({
      getCaptureSource() {
        if (!compareRecording || !playbackPath || loadError) return null
        if (compareRecording.kind === 'image') {
          const el = imgRef.current
          if (!el || !el.naturalWidth || !el.naturalHeight) return null
          return {
            el,
            width: el.naturalWidth,
            height: el.naturalHeight,
            filter: picture.filter,
            currentTime: 0,
            burnedShapes: savedDrawingsFor(picture.showsBase, [...savedById.values()])
          }
        }
        const el = videoRef.current
        if (!el || !el.videoWidth || !el.videoHeight) return null
        return {
          el,
          width: el.videoWidth,
          height: el.videoHeight,
          filter: picture.filter,
          currentTime: el.currentTime
        }
      },
      takeShapes() {
        // Every shape (Ctrl+S re-composites onto the clean base), with a label being typed committed.
        const all = drawing.withDraft(drawing.shapes)
        if (drawing.textDraft) drawing.commitText()
        return all
      },
      // The Both capture draws over what this side shows: shapes already burned into it are left out.
      peekShapes: () => drawing.withDraft(shownShapes),
      getMirror() {
        // The pan goes to the projector in media px, so its differently sized pane shows the same region (see projectorPan.ts).
        const m = mirrorRef.current
        const scale = mediaDisplayScale(surfaceRef.current?.getBoundingClientRect(), mediaSize?.w, mediaSize?.h, true)
        const video = videoRef.current
        const playing = !!video && !video.paused && !video.ended
        return { ...m, playing, view: { ...m.view, pan: panToMedia(m.view.pan, scale) } }
      },
      getAnnotation: () => annotation,
      drawingsUnread: () => drawingsUnread,
      getToken: (recordingId) => tokenFor(tokenRef.current, recordingId),
      reloadAnnotation(savedShapesJson, updatedAt, savedView) {
        if (compareRecording) tokenRef.current = tokenAfterSave(tokenRef.current, compareRecording.id, updatedAt)
        // Right away, so the busted image doesn't show the just-saved shapes twice until the re-read lands.
        setAnnotation((a) => (a ? { ...a, shapesJson: savedShapesJson, view: savedView, ...(updatedAt ? { updatedAt } : {}) } : a))
        loadAnnotation(compareRecording)
      },
      adoptSaved(recordingId, saved, force = false) {
        // Not loaded yet (its pending read brings the new version) or a different picture: nothing to adopt.
        if (
          !mayAdopt({
            recordingId,
            shownRecordingId: compareRecording?.id ?? null,
            loadedAnnotationRecordingId: annotation?.recordingId ?? null,
            unsavedCount: rightUnsaved,
            force
          })
        )
          return false
        tokenRef.current = tokenAfterSave(tokenRef.current, recordingId, saved.updatedAt)
        // A read still in flight predates this version: it must not roll the token back.
        annotationReqRef.current++
        if (drawing.textDraft) drawing.cancelText()
        drawing.replaceWithSaved([...parseSavedShapes(saved.shapesJson).values()])
        // N85: its brightness too, or this side's next save would undo it.
        const taken = saved.view
        setViewSeededFor(recordingId)
        if (taken) onViewChangeRef.current((v) => ({ ...v, brightness: taken.brightness, contrast: taken.contrast }))
        setAnnotation((a) => (a && a.recordingId === recordingId ? adoptedAnnotation(a, saved) : a))
        return true
      },
      undo: drawing.undo,
      redo: drawing.redo,
      clear: drawing.clear,
      markSaved: drawing.markSaved,
      cancelText: drawing.cancelText,
      hasTextDraft: () => !!drawing.textDraft,
      togglePlay,
      stepFrames: step,
      seekBy(seconds) {
        const el = videoRef.current
        if (el) el.currentTime = clampTime(el, el.currentTime + seconds)
      },
      stop() {
        const el = videoRef.current
        if (!el) return
        el.pause()
        el.currentTime = 0
      },
      currentFrame() {
        const el = videoRef.current
        return el && compareRecording?.fps ? frameAt(el.currentTime, compareRecording.fps, compareRecording.frameCount) : 0
      }
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [compareRecording, playbackPath, loadError, drawing, shownShapes, annotation, loadAnnotation, unsavedCount, rightUnsaved, mediaSize, picture.showsBase, picture.filter, savedById]
  )

  // The label editor is placed for the view it opened in: a zoom or pan commits it (like clicking elsewhere).
  useEffect(() => {
    if (drawing.textDraft) drawing.commitText()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.zoom, view.pan.x, view.pan.y])

  // Ctrl+wheel zooms this side at the pointer (like the main stage).
  const hasSurface = !!playbackPath && !!compareRecording && !loadError
  useEffect(() => {
    const el = surfaceRef.current
    if (!el) return
    const surface = el
    function onWheel(e: WheelEvent): void {
      if (!e.ctrlKey || e.deltaY === 0) return
      e.preventDefault()
      // Zooming a side makes it the active one (Z, Esc and the Brightness popover then act on it too).
      useAppStore.getState().setCompareActivePane(1)
      const rect = surface.getBoundingClientRect()
      const qx = e.clientX - rect.left - rect.width / 2
      const qy = e.clientY - rect.top - rect.height / 2
      onViewChangeRef.current((v) => limitedRef.current(zoomAt(v, v.zoom + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP), qx, qy)))
    }
    surface.addEventListener('wheel', onWheel, { passive: false })
    return () => surface.removeEventListener('wheel', onWheel)
  }, [hasSurface])

  function zoomButton(delta: number): void {
    onViewChange((v) => limited(zoomAt(v, v.zoom + delta, 0, 0)))
  }

  /** `v` with its pan kept so the picture can't leave this side (N97). */
  function limited(v: SideView): SideView {
    const area = surfaceRect()
    if (!area || !mediaSize) return v
    const fit = computeFitScale(area, mediaSize.w, mediaSize.h)
    const pan = limitPan(v.pan, v.zoom, { w: area.width, h: area.height }, mediaSize.w * fit, mediaSize.h * fit)
    return pan.x === v.pan.x && pan.y === v.pan.y ? v : { ...v, pan }
  }
  limitedRef.current = limited

  function surfaceRect(): DOMRect | null {
    return surfaceRef.current?.getBoundingClientRect() ?? null
  }

  const isActivePane = activePane === 1
  const isVideo = !!compareRecording && compareRecording.kind !== 'image'
  const infoLine = compareRecording
    ? stageInfoLine({
        patientId: null,
        isImage: compareRecording.kind === 'image',
        frame: compareRecording.fps ? frameAt(currentTime, compareRecording.fps, compareRecording.frameCount) : 0,
        frameCount: compareRecording.frameCount,
        fps: compareRecording.fps
      })
    : ''

  return (
    <div
      className={`cmp-pane${isActivePane ? ' is-active' : ''}${linked ? '' : ' is-unlinked'}`}
      // Guide §7: "Click a side" makes it active (its header and edges count too).
      onMouseDown={() => {
        if (compareRecording) setCompareActivePane(1)
      }}
    >
      <ComparePaneHeader recording={compareRecording} side="Right" active={!linked && isActivePane} onChange={compareRecording ? () => openCompareChooser('right') : undefined} />
      <div
        className="cmp-surface"
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 0,
          position: 'relative',
          overflow: 'hidden',
          background: '#000'
        }}
        role="region"
        aria-label={isActivePane ? 'Right side (active)' : 'Right side'}
        onMouseDown={(e) => {
          if (!compareRecording) return
          const wasActive = activePane === 1
          setCompareActivePane(1)
          // A click that only switches to this side doesn't draw (the crosshair shows once it's active).
          if (!wasActive) return
          // Draw mode: this side draws with the shared tools ("Each side keeps its own drawings").
          const rect = surfaceRect()
          if (drawMode && mediaSize && rect && e.button === 0 && surfaceRef.current?.contains(e.target as Node)) {
            e.preventDefault()
            drawing.begin(e, rect, mediaSize, drawSettings)
            return
          }
          // Zoomed, outside draw mode: a primary-button drag pans this side.
          if (!drawMode && view.zoom > ZOOM_MIN && e.button === 0 && surfaceRef.current?.contains(e.target as Node)) {
            e.preventDefault()
            panDragRef.current = { x: e.clientX, y: e.clientY, panX: view.pan.x, panY: view.pan.y }
          }
        }}
        onMouseMove={(e) => {
          const drag = panDragRef.current
          if (drag) {
            if ((e.buttons & 1) === 0) {
              panDragRef.current = null
              return
            }
            const pan = { x: drag.panX + e.clientX - drag.x, y: drag.panY + e.clientY - drag.y }
            onViewChange((v) => (v.zoom > ZOOM_MIN ? limited({ ...v, pan }) : v))
            return
          }
          const rect = surfaceRect()
          if (rect && mediaSize && drawing.isDrawing()) drawing.move(e, rect, mediaSize)
        }}
        onMouseUp={() => {
          panDragRef.current = null
          drawing.end()
        }}
        onMouseLeave={() => {
          panDragRef.current = null
          drawing.leave()
        }}
      >
        {compareRecording && playbackPath ? (
          <>
            <div style={{ position: 'absolute', top: 10, left: 10, zIndex: 2, display: 'flex', flexDirection: 'column', gap: 4, pointerEvents: 'none' }}>
              {infoLine ? <div className="stage-info">{infoLine}</div> : null}
              {view.zoom > ZOOM_MIN ? (
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    setCompareActivePane(1)
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto' }}
                >
                  <span className="stage-info">Zoom</span>
                  <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => zoomButton(-ZOOM_STEP)} title="Zoom out (right side)" aria-label="Zoom out (right side)">
                    −
                  </button>
                  <span className="stage-info" style={{ width: 44, textAlign: 'center' }}>
                    {Math.round(view.zoom * 100)}%
                  </span>
                  <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => zoomButton(ZOOM_STEP)} disabled={view.zoom >= ZOOM_MAX} title="Zoom in (right side)" aria-label="Zoom in (right side)">
                    +
                  </button>
                  <button type="button"
                    className="icon-btn"
                    style={{ width: 24, height: 24, fontSize: 10 }}
                    onClick={() => onViewChange((v) => ({ ...v, zoom: ZOOM_MIN, pan: { x: 0, y: 0 } }))}
                    title="Reset zoom (right side)"
                    aria-label="Reset zoom (right side)"
                  >
                    1:1
                  </button>
                </div>
              ) : null}
            </div>
            {isVideo ? (
              <div className="cmp-time">
                {formatTime(currentTime)} / {formatTime(duration)}
              </div>
            ) : null}
          </>
        ) : null}
        {!compareRecording ? (
          <button type="button" className="btn btn-primary" onClick={() => openCompareChooser('right')}>
            Choose a recording…
          </button>
        ) : !playbackPath && !loadError ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Preparing…</div>
        ) : !playbackPath || loadError ? (
          // F95: the file couldn't be shown (moved, unreadable): say so instead of a black pane.
          <div role="alert" style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center', padding: 12 }}>
            {playbackPath ? "Couldn't show this recording." : "Couldn't prepare this recording."}
            <div style={{ marginTop: 8, display: 'flex', gap: 8, justifyContent: 'center' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setTries((n) => n + 1)
                  onRetry()
                }}
              >
                Try again
              </button>
              <button type="button" className="btn" onClick={() => openCompareChooser('right')}>
                Choose another…
              </button>
            </div>
          </div>
        ) : (
          // The media fills this box "contain"-style, so the drawing overlay (same fit) lines up exactly.
          <div
            ref={surfaceRef}
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              overflow: 'hidden',
              cursor: canDraw ? 'crosshair' : !drawMode && view.zoom > ZOOM_MIN ? 'grab' : undefined
            }}
          >
            {/* This side's magnifier: media and drawings zoom/pan together; the sun filters the media only. */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                transform: `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})`,
                transformOrigin: 'center center'
              }}
            >
            {compareRecording.kind === 'image' ? (
              <img
                // Loaded anew with everything that was reset for it (N100): the same file would not report its size again.
                key={`${loadSeq}|${tries}`}
                ref={imgRef}
                src={picture.src ?? undefined}
                alt={maskForDisplay(compareRecording.fileName)}
                draggable={false}
                onLoad={(e) => {
                  setMediaSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                  picture.onLoad()
                }}
                onError={() => {
                  // A base that can't be shown: the saved file stands in for it.
                  if (picture.onError()) return
                  setMediaSize(null)
                  setLoadError(true)
                }}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: picture.filter }}
              />
            ) : (
              <video
                ref={videoRef}
                src={toFileUrl(playbackPath)}
                loop={rightVideoLoops(repeat, linkActive)}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: picture.filter }}
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget
                  applyPlaybackSpeed(el, speed)
                  setDuration(el.duration)
                  setMediaSize({ w: el.videoWidth, h: el.videoHeight })
                  const start = startTimeRef.current
                  startTimeRef.current = null
                  if (start !== null && start > 0) el.currentTime = Math.min(start, el.duration || start)
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onSeeked={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onPlay={() => {
                  setPlaying(true)
                  onMirrorChange()
                }}
                onPause={() => {
                  setPlaying(false)
                  onMirrorChange()
                }}
                onError={() => {
                  setMediaSize(null)
                  setLoadError(true)
                }}
              />
            )}
            {mediaSize ? <DrawingLayer shapes={liveShapes} mediaW={mediaSize.w} mediaH={mediaSize.h} now={Date.now()} /> : null}
            </div>
            {drawingsUnread ? <DrawingsUnreadNote onRetry={() => loadAnnotation(compareRecording)} /> : null}
            {drawing.textDraft ? (
              <div style={{ position: 'absolute', left: drawing.textDraft.screenX, top: drawing.textDraft.screenY, transform: labelEditorShift(drawing.textDraft.value, drawing.textDraft.fontPx), zIndex: 3 }}>
                <textarea
                  autoFocus
                  rows={textLines(drawing.textDraft.value).length}
                  aria-label="Label text (right side)"
                  value={drawing.textDraft.value}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const value = e.target.value
                    drawing.setTextDraft((d) => (d ? { ...d, value } : d))
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      drawing.commitText()
                    }
                  }}
                  onBlur={() => drawing.commitText()}
                  style={{
                    fontFamily: 'Consolas, monospace',
                    fontSize: drawing.textDraft.fontPx,
                    lineHeight: TEXT_LINE_HEIGHT,
                    color: drawing.textDraft.color,
                    background: drawing.textDraft.bg ?? 'transparent',
                    border: '1px dashed var(--border)',
                    padding: '2px 4px',
                    minWidth: 80,
                    resize: 'none'
                  }}
                />
              </div>
            ) : null}
          </div>
        )}
      </div>
      {isVideo && !linkActive ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0' }}>
          <button type="button" className="btn btn-primary" style={{ height: 34, padding: '0 14px' }} onClick={togglePlay} aria-label={playing ? 'Pause right side' : 'Play right side'}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="btn" style={{ height: 34, padding: '0 10px' }} onClick={() => step(-1)} disabled={!compareRecording?.fps} title={compareRecording?.fps ? 'Previous frame' : 'The frame rate of this video is not known'} aria-label="Previous frame (right side)">
            −1
          </button>
          <button type="button" className="btn" style={{ height: 34, padding: '0 10px' }} onClick={() => step(1)} disabled={!compareRecording?.fps} title={compareRecording?.fps ? 'Next frame' : 'The frame rate of this video is not known'} aria-label="Next frame (right side)">
            +1
          </button>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{formatTime(currentTime)}</div>
        </div>
      ) : null}
    </div>
  )
})

export default ComparePanel
