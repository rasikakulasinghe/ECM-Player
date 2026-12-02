import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { Annotation, Shape } from '@shared/types'
import { useAppStore } from '../state/store'
import { linkApplies } from '../lib/compareRules'
import { toFileUrl } from '../lib/fileUrl'
import { maskForDisplay } from '../lib/usePatientMask'
import { DrawingLayer } from '../lib/drawingShapes'
import { useSideDrawing, type SideDrawingSettings } from '../lib/useSideDrawing'
import { registerDrawingSide } from '../lib/drawingHandoff'
import { countPendingSavedEdits, parseSavedShapes } from '../lib/annotationDiff'
import { mayAdopt, tokenAfterRead, tokenAfterSave, tokenFor, type AnnotationToken } from '../lib/annotationToken'
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, viewFilterCss, zoomAt, type SideView } from '../lib/sideView'
import { mediaDisplayScale, panToMedia } from '../lib/projectorPan'

function formatTime(t: number): string {
  if (!Number.isFinite(t)) return '00:00.00'
  const m = Math.floor(t / 60)
  const s = (t % 60).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

export interface ComparePanelCaptureSource {
  el: HTMLVideoElement | HTMLImageElement
  width: number
  height: number
  /** 0 for an image-kind recording, which has no time axis. */
  currentTime: number
}

export interface ComparePanelHandle {
  /** The compare pane's current frame source, or null when there's nothing ready to capture. */
  getCaptureSource(): ComparePanelCaptureSource | null
  /** This side's own drawings (guide §7 "Each side keeps its own drawings"); a label being typed is committed first. */
  takeShapes(): Shape[]
  /** The same, read-only (a label being typed is included but not committed) -- for the Both capture. */
  peekShapes(): Shape[]
  /** Time and live drawings for the projector mirror (read on demand, not kept in Stage state). */
  getMirror(): { time: number; shapes: Shape[]; baseImagePath: string | null; view: SideView }
  /** The saved annotation of the picture on this side (null for videos and un-annotated pictures). */
  getAnnotation(): Annotation | null
  /** This side's version token for `recordingId` (sent with an in-place save); null when none is known. */
  getToken(recordingId: number): string | null
  /**
   * After this side's in-place save: takes `savedShapesJson` as burned in straight away (and
   * `updatedAt`, the save result's version token, so a quick second save isn't refused), then re-reads the annotation.
   */
  reloadAnnotation(savedShapesJson: string, updatedAt?: string): void
  /**
   * The picture shown here was saved elsewhere (the other side, or a "Save as new picture" that
   * moved this side's edits into a copy): this layer becomes `saved`'s shapes, history cleared,
   * and its version token becomes `saved.updatedAt`. Without `force`, only when this side has
   * no unsaved drawings (otherwise it keeps its layer and old token, so its next save is refused).
   * True when adopted.
   */
  adoptSaved(recordingId: number, saved: { shapesJson: string; updatedAt: string }, force?: boolean): boolean
  undo(): void
  redo(): void
  /** False when there was nothing to clear. */
  clear(): boolean
  markSaved(ids: string[]): void
  /** Esc: cancels a label being typed on this side; true when there was one. */
  cancelText(): boolean
}

/** What the main stage needs to know about this side (toolbar state, projector mirror). */
export interface CompareSideState {
  canUndo: boolean
  canRedo: boolean
  unsavedCount: number
}

interface ComparePanelProps {
  /** Whether this pane's playback should follow the main stage's time proportionally. */
  linked: boolean
  /** Which pane ("C" without Shift) and keyboard focus (`[`/`]`) currently target: 0 = main stage, 1 = this pane. */
  activePane: 0 | 1
  mainCurrentTime: number
  mainPlaying: boolean
  mainDuration: number
  /** The main stage's draw mode and toolbar choices: drawing here uses the same tools. */
  drawMode: boolean
  drawSettings: SideDrawingSettings
  onStateChange: (state: CompareSideState) => void
  /** This side's magnifier and sun (owned by the main stage, which routes Z / Esc / the Brightness popover here while this side is active). */
  view: SideView
  onViewChange: (update: (v: SideView) => SideView) => void
  /** Called when the projector mirror (time or live drawings) needs a refresh; read the values with `getMirror()`. */
  onMirrorChange: () => void
}

const ComparePanel = forwardRef<ComparePanelHandle, ComparePanelProps>(function ComparePanel(
  { linked, activePane, mainCurrentTime, mainPlaying, mainDuration, drawMode, drawSettings, onStateChange, view, onViewChange, onMirrorChange },
  ref
) {
  const compareRecording = useAppStore((s) => s.compareRecording)
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const toggleCompare = useAppStore((s) => s.toggleCompare)
  const toggleCompareLink = useAppStore((s) => s.toggleCompareLink)
  const swapCompare = useAppStore((s) => s.swapCompare)
  const openCompareChooser = useAppStore((s) => s.openCompareChooser)
  const setCompareActivePane = useAppStore((s) => s.setCompareActivePane)

  const [playbackPath, setPlaybackPath] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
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
  const annotationReqRef = useRef(0)
  const loadAnnotation = useCallback((rec: { id: number; kind: string } | null) => {
    const req = ++annotationReqRef.current
    if (!rec || rec.kind !== 'image') {
      setAnnotation(null)
      return
    }
    void window.api.annotations
      .get(rec.id)
      .catch(() => null)
      .then((a) => {
        if (req === annotationReqRef.current) setAnnotation(a && a.recordingId === rec.id ? a : null)
      })
  }, [])
  // `updatedAt` of the saved annotation this side's layer is based on: from the first read per
  // recording, then only a save result or an adopt (a re-read must not advance it).
  const tokenRef = useRef<AnnotationToken | null>(null)
  useEffect(() => {
    setAnnotation(null)
    tokenRef.current = null
    loadAnnotation(compareRecording)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareRecording?.id, compareRecording?.kind, loadAnnotation])
  // Ids/content of the shapes burned into the annotated file on disk.
  const savedById = useMemo(() => parseSavedShapes(annotation?.shapesJson), [annotation])
  useEffect(() => {
    if (annotation && annotation.recordingId === compareRecording?.id) {
      tokenRef.current = tokenAfterRead(tokenRef.current, annotation)
      drawing.seed([...savedById.values()])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annotation])
  // While drawing on an annotated picture: its pristine base with every shape;
  // otherwise the annotated file with only the shapes not yet burned into it.
  const showingBase = drawMode && activePane === 1 && !!annotation
  const shownShapes = showingBase ? drawing.shapes : drawing.shapes.filter((sh) => !savedById.has(sh.id))
  const unsavedCount = useMemo(
    () => drawing.shapes.filter((sh) => !drawing.savedIds.has(sh.id) && !savedById.has(sh.id)).length + countPendingSavedEdits(savedById, drawing.shapes),
    [drawing.shapes, drawing.savedIds, savedById]
  )

  // Swap hands this side a start time (guide §7: each side stays where it was).
  const startTimeRef = useRef<number | null>(null)
  useEffect(() => {
    startTimeRef.current = useAppStore.getState().compareStartTime
    if (startTimeRef.current !== null) useAppStore.setState({ compareStartTime: null })
  }, [compareRecording])

  // Leaving draw mode abandons a stroke or label in progress (like the main stage).
  useEffect(() => {
    if (!drawMode) drawing.cancelInProgress()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawMode])

  // A label being edited is hidden under its editor (like the main stage).
  const editingId = drawing.textDraft?.editing?.id ?? null
  const visibleShapes = editingId ? shownShapes.filter((sh) => sh.id !== editingId) : shownShapes
  const liveShapes = drawing.inProgress ? [...visibleShapes, ...drawing.laser, drawing.inProgress] : [...visibleShapes, ...drawing.laser]
  // Toolbar state: only when it actually changes (Stage re-renders on it).
  useEffect(() => {
    onStateChange({ canUndo: drawing.canUndo, canRedo: drawing.canRedo, unsavedCount })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing.canUndo, drawing.canRedo, unsavedCount])
  const draft = drawing.textDraft
  // A new label with text, or an edit that changes (or empties) a label.
  const pendingLabel = draft && (draft.editing ? draft.value.trim() !== draft.editing.text : !!draft.value.trim()) ? 1 : 0
  useEffect(() => {
    useAppStore.setState({ compareRightUnsaved: unsavedCount + pendingLabel })
  }, [unsavedCount, pendingLabel])
  // Time (for Swap) and the projector mirror: no Stage state, just a nudge.
  const baseImagePath = showingBase && annotation ? annotation.basePath : null
  const mirrorRef = useRef({ time: 0, shapes: [] as Shape[], baseImagePath: null as string | null, view })
  mirrorRef.current = { time: currentTime, shapes: liveShapes, baseImagePath, view }
  useEffect(() => {
    useAppStore.setState({ compareRightTime: currentTime })
  }, [currentTime])
  useEffect(() => {
    onMirrorChange()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime, drawing.shapes, drawing.laser, drawing.inProgress, baseImagePath, editingId, savedById, view, mediaSize])
  useEffect(() => () => useAppStore.setState({ compareRightUnsaved: 0, compareRightTime: 0 }), [])
  // The mirrored pan (media px) depends on this surface's size: re-push when it resizes on its own.
  const hasMirrorSurface = !!playbackPath && !!compareRecording
  useEffect(() => {
    const el = surfaceRef.current
    if (!el) return
    const observer = new ResizeObserver(() => onMirrorChange())
    observer.observe(el)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMirrorSurface])

  const isVideo = !!compareRecording && compareRecording.kind !== 'image'
  const mainKind = useAppStore((st) => st.selectedRecording?.kind)
  // Both sides must be videos for linking to do anything (E-87).
  const linkActive = linked && linkApplies(mainKind, compareRecording?.kind)

  useEffect(() => {
    setPlaybackPath(null)
    setLoadError(false)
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
      .preview(compareRecording.id, token)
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
  }, [compareRecording])

  function step(delta: number): void {
    const el = videoRef.current
    if (!el || !compareRecording?.fps) return
    el.pause()
    el.currentTime = Math.max(0, el.currentTime + delta / compareRecording.fps)
  }

  function togglePlay(): void {
    const el = videoRef.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }

  // Link-sync: when linked, follow the main stage's time proportionally
  // (duration-ratio mapping, no manual offset) instead of a fixed delta --
  // skipped for an image-kind compare recording, which has no time axis.
  useEffect(() => {
    if (!linkActive) return
    const el = videoRef.current
    if (!el || !Number.isFinite(mainDuration) || !Number.isFinite(duration) || !mainDuration || !duration) return
    const target = Math.max(0, Math.min(duration, (mainCurrentTime / mainDuration) * duration))
    if (Math.abs(el.currentTime - target) > 0.2) {
      el.currentTime = target
    }
  }, [linkActive, mainCurrentTime, mainDuration, duration])

  useEffect(() => {
    if (!linkActive) return
    const el = videoRef.current
    if (!el) return
    if (mainPlaying && el.paused) void el.play()
    else if (!mainPlaying && !el.paused) el.pause()
  }, [linkActive, mainPlaying])

  useImperativeHandle(
    ref,
    () => ({
      getCaptureSource() {
        if (!compareRecording || !playbackPath) return null
        if (compareRecording.kind === 'image') {
          const el = imgRef.current
          if (!el || !el.naturalWidth || !el.naturalHeight) return null
          return {
            el,
            width: el.naturalWidth,
            height: el.naturalHeight,
            currentTime: 0
          }
        }
        const el = videoRef.current
        if (!el || !el.videoWidth || !el.videoHeight) return null
        return {
          el,
          width: el.videoWidth,
          height: el.videoHeight,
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
        return { ...m, view: { ...m.view, pan: panToMedia(m.view.pan, scale) } }
      },
      getAnnotation: () => annotation,
      getToken: (recordingId) => tokenFor(tokenRef.current, recordingId),
      reloadAnnotation(savedShapesJson, updatedAt) {
        if (compareRecording) tokenRef.current = tokenAfterSave(tokenRef.current, compareRecording.id, updatedAt)
        // Right away, so the busted image doesn't show the just-saved shapes twice until the re-read lands.
        setAnnotation((a) => (a ? { ...a, shapesJson: savedShapesJson, ...(updatedAt ? { updatedAt } : {}) } : a))
        loadAnnotation(compareRecording)
      },
      adoptSaved(recordingId, saved, force = false) {
        // Not loaded yet (its pending read brings the new version) or a different picture: nothing to adopt.
        if (
          !mayAdopt({
            recordingId,
            shownRecordingId: compareRecording?.id ?? null,
            loadedAnnotationRecordingId: annotation?.recordingId ?? null,
            unsavedCount: unsavedCount + pendingLabel,
            force
          })
        )
          return false
        tokenRef.current = tokenAfterSave(tokenRef.current, recordingId, saved.updatedAt)
        // A read still in flight predates this version: it must not roll the token back.
        annotationReqRef.current++
        if (drawing.textDraft) drawing.cancelText()
        drawing.replaceWithSaved([...parseSavedShapes(saved.shapesJson).values()])
        setAnnotation((a) => (a && a.recordingId === recordingId ? { ...a, shapesJson: saved.shapesJson, updatedAt: saved.updatedAt } : a))
        return true
      },
      undo: drawing.undo,
      redo: drawing.redo,
      clear: drawing.clear,
      markSaved: drawing.markSaved,
      cancelText: drawing.cancelText
    }),
    [compareRecording, playbackPath, drawing, shownShapes, annotation, loadAnnotation, unsavedCount, pendingLabel, mediaSize]
  )

  // The label editor is placed for the view it opened in: a zoom or pan commits it (like clicking elsewhere).
  useEffect(() => {
    if (drawing.textDraft) drawing.commitText()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.zoom, view.pan.x, view.pan.y])

  // Ctrl+wheel zooms this side at the pointer (like the main stage).
  const hasSurface = !!playbackPath && !!compareRecording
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
      onViewChangeRef.current((v) => zoomAt(v, v.zoom + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP), qx, qy))
    }
    surface.addEventListener('wheel', onWheel, { passive: false })
    return () => surface.removeEventListener('wheel', onWheel)
  }, [hasSurface])

  function zoomButton(delta: number): void {
    onViewChange((v) => zoomAt(v, v.zoom + delta, 0, 0))
  }

  function surfaceRect(): DOMRect | null {
    return surfaceRef.current?.getBoundingClientRect() ?? null
  }

  const isActivePane = activePane === 1

  return (
    <div
      style={{
        width: '50%',
        flex: 'none',
        borderLeft: '1px solid var(--border)',
        outline: isActivePane ? '2px solid var(--accent)' : 'none',
        outlineOffset: -2,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        background: '#000'
      }}
    >
      {/* Guide §7 "The compare buttons above the two pictures". */}
      <div
        style={{
          padding: '6px 10px',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'var(--bg-header)',
          borderBottom: '1px solid var(--border)'
        }}
      >
        <button
          type="button"
          className="btn"
          aria-pressed={linked}
          disabled={!compareRecording}
          style={{
            height: 30,
            padding: '0 10px',
            fontWeight: 600,
            color: linked ? 'var(--accent)' : undefined
          }}
          title={linked ? 'Linked: one Play runs both (L)' : 'Unlinked: each side has its own play bar (L)'}
          onClick={toggleCompareLink}
        >
          {linked ? '🔗 Linked' : 'Unlinked'}
        </button>
        <button
          type="button"
          className="btn"
          style={{ height: 30, padding: '0 10px' }}
          disabled={!compareRecording}
          title="Change left and right"
          onClick={swapCompare}
        >
          ⇄ Swap
        </button>
        <div
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 12.5,
            color: 'var(--text-muted)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          {compareRecording ? maskForDisplay(compareRecording.fileName) : ''}
        </div>
        <button className="btn" style={{ height: 30, padding: '0 10px' }} title="Close compare (Esc or Ctrl+D)" onClick={toggleCompare}>
          ✕ Close compare
        </button>
      </div>
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 0,
          position: 'relative'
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
            onViewChange((v) => (v.zoom > ZOOM_MIN ? { ...v, pan } : v))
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
        {isActivePane ? <ActiveTag /> : null}
        {compareRecording ? (
          <button
            type="button"
            className="icon-btn"
            title="Pick a different recording for the right side"
            aria-label="Pick a different recording for the right side"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => openCompareChooser('right')}
            style={{
              position: 'absolute',
              top: 8,
              right: 8,
              width: 32,
              height: 32,
              zIndex: 2,
              background: 'rgba(0,0,0,.55)',
              color: '#fff',
              borderRadius: 6
            }}
          >
            ⇆
          </button>
        ) : null}
        {compareRecording && playbackPath ? (
          <div
            onMouseDown={(e) => {
              e.stopPropagation()
              setCompareActivePane(1)
            }}
            style={{ position: 'absolute', bottom: 8, left: 8, zIndex: 2, display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,.55)', borderRadius: 6, padding: 2 }}
          >
            <button className="icon-btn" style={{ width: 24, height: 24, color: '#fff' }} onClick={() => zoomButton(-ZOOM_STEP)} disabled={view.zoom <= ZOOM_MIN} title="Zoom out (right side)" aria-label="Zoom out (right side)">
              −
            </button>
            <span style={{ fontSize: 11, color: '#ddd', width: 40, textAlign: 'center' }}>{Math.round(view.zoom * 100)}%</span>
            <button className="icon-btn" style={{ width: 24, height: 24, color: '#fff' }} onClick={() => zoomButton(ZOOM_STEP)} disabled={view.zoom >= ZOOM_MAX} title="Zoom in (right side)" aria-label="Zoom in (right side)">
              +
            </button>
            {view.zoom > ZOOM_MIN ? (
              <button
                className="icon-btn"
                style={{ width: 24, height: 24, fontSize: 10, color: '#fff' }}
                onClick={() => onViewChange((v) => ({ ...v, zoom: ZOOM_MIN, pan: { x: 0, y: 0 } }))}
                title="Reset zoom (right side)"
                aria-label="Reset zoom (right side)"
              >
                1:1
              </button>
            ) : null}
          </div>
        ) : null}
        {!compareRecording ? (
          <button type="button" className="btn btn-primary" onClick={() => openCompareChooser('right')}>
            Choose a recording…
          </button>
        ) : !playbackPath ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>{loadError ? "Couldn't prepare this recording." : 'Preparing…'}</div>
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
                ref={imgRef}
                src={baseImagePath ? toFileUrl(baseImagePath) : toFileUrl(playbackPath, thumbVersion)}
                alt={maskForDisplay(compareRecording.fileName)}
                draggable={false}
                onLoad={(e) => setMediaSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: viewFilterCss(view) }}
              />
            ) : (
              <video
                ref={videoRef}
                src={toFileUrl(playbackPath)}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: viewFilterCss(view) }}
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget
                  setDuration(el.duration)
                  setMediaSize({ w: el.videoWidth, h: el.videoHeight })
                  const start = startTimeRef.current
                  startTimeRef.current = null
                  if (start !== null && start > 0) el.currentTime = Math.min(start, el.duration || start)
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onSeeked={(e) => setCurrentTime(e.currentTarget.currentTime)}
              />
            )}
            {mediaSize ? <DrawingLayer shapes={liveShapes} mediaW={mediaSize.w} mediaH={mediaSize.h} now={Date.now()} /> : null}
            </div>
            {drawing.textDraft ? (
              <div style={{ position: 'absolute', left: drawing.textDraft.screenX, top: drawing.textDraft.screenY, transform: 'translate(-2px, -100%)', zIndex: 3 }}>
                <textarea
                  autoFocus
                  rows={1}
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
      {compareRecording && compareRecording.kind !== 'image' ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            borderTop: '1px solid var(--border)'
          }}
        >
          <button
            className="btn btn-primary"
            style={{ height: 34, padding: '0 14px' }}
            onClick={togglePlay}
            disabled={linkActive}
            title={linkActive ? 'Unlink to control this pane directly' : undefined}
          >
            Play
          </button>
          <button
            className="btn"
            style={{ height: 34, padding: '0 10px' }}
            onClick={() => step(-1)}
            disabled={linkActive}
            title={linkActive ? 'Unlink to control this pane directly' : 'Previous frame'}
          >
            −1
          </button>
          <button
            className="btn"
            style={{ height: 34, padding: '0 10px' }}
            onClick={() => step(1)}
            disabled={linkActive}
            title={linkActive ? 'Unlink to control this pane directly' : 'Next frame'}
          >
            +1
          </button>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-muted)',
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {formatTime(currentTime)}
          </div>
        </div>
      ) : null}
    </div>
  )
})

/** The "Active" tag on the side your keys act on (guide §7). */
export function ActiveTag(): JSX.Element {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        top: 8,
        left: 8,
        zIndex: 2,
        padding: '2px 8px',
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: '.04em',
        background: 'var(--accent)',
        color: '#fff',
        pointerEvents: 'none'
      }}
    >
      Active
    </div>
  )
}

export default ComparePanel
