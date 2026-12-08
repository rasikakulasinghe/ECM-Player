import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { DrawTool, Point, Shape } from '@shared/types'
import {
  ERASER_RADIUS_PX,
  TEXT_DRAG_THRESHOLD_PX,
  applyRedo,
  applyUndo,
  buildDraggableShape,
  clientToMediaPoint,
  computeFitScale,
  hitTestShape,
  newShapeId,
  isEmptyShape,
  type HistoryAction,
  type InProgressDraw
} from './drawingEngine'
import { LASER_FADE_MS } from './drawingShapes'
import { expireLaser } from './compareRules'
import { captureSnapshot, restoreFromHandoff, takeHandoff, type DrawingSnapshot } from './drawingHandoff'

/** The toolbar choices the main stage owns and shares with the compare pane. */
export interface SideDrawingSettings {
  tool: DrawTool
  color: string
  strokeWidthPx: number
  textSizePx: number
  textBg: boolean
}

export interface SideTextDraft {
  id: string
  /** Position inside the drawing surface, in CSS px. */
  screenX: number
  screenY: number
  mediaPoint: Point
  value: string
  fontPx: number
  fontSizeNative: number
  color: string
  bg: string | null
  /** The saved label this draft edits (null: a new label). */
  editing: TextShape | null
}

type TextShape = Extract<Shape, { kind: 'text' }>
type Media = { w: number; h: number }

interface SideTextDrag {
  shape: TextShape
  startClientX: number
  startClientY: number
  startPoint: Point
  moved: boolean
  rect: DOMRect
  media: Media
}


/**
 * One side's own drawing layer (guide §7 "Each side keeps its own drawings"),
 * for a surface with no zoom/pan: shapes, undo/redo, the stroke in progress,
 * laser strokes and a label draft (new, or editing an existing label; a
 * label can also be dragged). Cleared whenever `resetKey` changes (a
 * different recording) -- unless Swap handed that recording's layer over, which
 * is restored instead. `savedIds` marks shapes already saved into a new file.
 * `getView` gives this side's current magnifier (zoom, and pan in CSS px from
 * the surface centre), which pointer positions and the label editor map through.
 */
export function useSideDrawing(resetKey: number | null, getView: () => { zoom: number; pan: Point }) {
  const [shapes, setShapes] = useState<Shape[]>([])
  const [laser, setLaser] = useState<Shape[]>([])
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([])
  const [redoStack, setRedoStack] = useState<HistoryAction[]>([])
  const [inProgress, setInProgress] = useState<Shape | null>(null)
  const [textDraft, setTextDraft] = useState<SideTextDraft | null>(null)
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const drawingRef = useRef<InProgressDraw | null>(null)
  const textDragRef = useRef<SideTextDrag | null>(null)
  // Id of the draft last cancelled (Esc, leaving draw mode): its unmount blur must not commit it.
  const cancelledTextIdRef = useRef<string | null>(null)
  const seededKeyRef = useRef<number | null>(null)
  const colorRef = useRef('#fff')

  useEffect(() => {
    // Swap may have handed this recording's layer over from the other side (guide §7).
    const restored = restoreFromHandoff(resetKey !== null ? takeHandoff(resetKey) : null, resetKey)
    setShapes(restored.shapes)
    setLaser([])
    setUndoStack(restored.undoStack)
    setRedoStack(restored.redoStack)
    setInProgress(null)
    // A draft still open belongs to the previous recording: its unmount blur must not commit it here.
    if (textDraft) cancelledTextIdRef.current = textDraft.id
    setTextDraft(null)
    setSavedIds(new Set(restored.savedIds))
    drawingRef.current = null
    textDragRef.current = null
    // Already merged on the other side: don't bring back saved shapes the user erased.
    seededKeyRef.current = restored.seededKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])

  // Laser strokes fade, then disappear (never undoable, never saved).
  // Ticks every animation frame while any are on screen, so DrawingLayer animates the fade (like the main stage).
  // `laser` keeps its identity until a stroke actually expires, so consumers keyed on it (the
  // projector mirror nudge, hence Stage) don't re-render every frame; `fadeFrame` re-renders only this side.
  const [, setFadeFrame] = useState(0)
  useEffect(() => {
    if (!laser.length) return
    let raf = 0
    const tick = (): void => {
      const now = Date.now()
      setLaser((prev) => expireLaser(prev, now, LASER_FADE_MS))
      setFadeFrame((n) => (n + 1) % 1_000_000)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [laser.length])

  function push(action: HistoryAction): void {
    setUndoStack((u) => [...u, action])
    setRedoStack([])
  }

  function toPoint(e: ReactMouseEvent, rect: DOMRect, media: { w: number; h: number }): { point: Point; scale: number } {
    const scale = computeFitScale(rect, media.w, media.h)
    const { zoom, pan } = getView()
    return { point: clientToMediaPoint(e.clientX, e.clientY, rect, pan, zoom, scale, media.w, media.h), scale }
  }

  function eraseAt(p: Point, radius: number): void {
    const d = drawingRef.current
    if (!d) return
    // Reads this render's shapes (the hook re-renders on every move), like the main stage.
    const erasedIds = new Set(d.erased.map((s) => s.id))
    const remaining: Shape[] = []
    let changed = false
    for (const s of shapes) {
      if (!erasedIds.has(s.id) && hitTestShape(s, p, radius)) {
        d.erased.push(s)
        changed = true
      } else remaining.push(s)
    }
    if (changed) setShapes(remaining)
  }

  function begin(e: ReactMouseEvent, rect: DOMRect, media: Media, settings: SideDrawingSettings): void {
    const { point, scale } = toPoint(e, rect, media)
    colorRef.current = settings.color
    if (settings.tool === 'text') {
      const editingId = textDraft?.editing?.id
      commitText()
      // Press on an existing label: a click opens it for editing, a drag moves it (decided on release).
      for (let i = shapes.length - 1; i >= 0; i--) {
        const s = shapes[i]
        if (s.kind === 'text' && s.id !== editingId && hitTestShape(s, point, 0)) {
          textDragRef.current = { shape: s, startClientX: e.clientX, startClientY: e.clientY, startPoint: point, moved: false, rect, media }
          return
        }
      }
      setTextDraft({
        id: newShapeId(),
        screenX: e.clientX - rect.left,
        screenY: e.clientY - rect.top,
        mediaPoint: point,
        value: '',
        // Shown at its final on-screen size (zoom included); the stored native size matches an unzoomed label.
        fontPx: settings.textSizePx * getView().zoom,
        fontSizeNative: settings.textSizePx / scale,
        color: settings.color,
        bg: settings.textBg ? 'rgba(0,0,0,0.6)' : null,
        editing: null
      })
      return
    }
    const d: InProgressDraw = {
      id: newShapeId(),
      tool: settings.tool,
      start: point,
      points: [point],
      widthNative: settings.strokeWidthPx / scale,
      eraserRadiusNative: ERASER_RADIUS_PX / scale,
      erased: []
    }
    drawingRef.current = d
    if (d.tool === 'eraser') {
      eraseAt(point, d.eraserRadiusNative)
      return
    }
    setInProgress(buildDraggableShape(d, point, settings.color))
  }

  function move(e: ReactMouseEvent, rect: DOMRect, media: Media): void {
    const drag = textDragRef.current
    if (drag) {
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) <= TEXT_DRAG_THRESHOLD_PX) return
        drag.moved = true
      }
      const { point } = toPoint(e, rect, media)
      const at = { x: drag.shape.at.x + point.x - drag.startPoint.x, y: drag.shape.at.y + point.y - drag.startPoint.y }
      const id = drag.shape.id
      setShapes((prev) => prev.map((s) => (s.id === id && s.kind === 'text' ? { ...s, at } : s)))
      return
    }
    const d = drawingRef.current
    if (!d) return
    const { point } = toPoint(e, rect, media)
    if (d.tool === 'eraser') {
      eraseAt(point, d.eraserRadiusNative)
      return
    }
    let p = point
    if (e.shiftKey && (d.tool === 'circle' || d.tool === 'rect')) {
      const dx = point.x - d.start.x
      const dy = point.y - d.start.y
      const side = Math.max(Math.abs(dx), Math.abs(dy))
      p = { x: d.start.x + (dx < 0 ? -side : side), y: d.start.y + (dy < 0 ? -side : side) }
    }
    d.points.push(p)
    setInProgress(buildDraggableShape(d, p, colorRef.current))
  }

  function openEditorFor(shape: TextShape, rect: DOMRect, media: Media): void {
    const scale = computeFitScale(rect, media.w, media.h)
    const { zoom, pan } = getView()
    // Inverse of clientToMediaPoint, relative to the surface.
    const screenX = rect.width / 2 + pan.x + (shape.at.x - media.w / 2) * scale * zoom
    const screenY = rect.height / 2 + pan.y + (shape.at.y - media.h / 2) * scale * zoom
    // The draft reuses the label's id, which an earlier Esc may have marked as cancelled.
    cancelledTextIdRef.current = null
    setTextDraft({
      id: shape.id,
      screenX,
      screenY,
      mediaPoint: shape.at,
      value: shape.text,
      fontPx: shape.fontSize * scale * zoom,
      fontSizeNative: shape.fontSize,
      color: shape.color,
      bg: shape.bg,
      editing: shape
    })
  }

  /** Release: ends a stroke, or a label press (click = edit, drag = one undoable move). */
  function end(): void {
    const drag = textDragRef.current
    if (drag) {
      textDragRef.current = null
      if (!drag.moved) {
        openEditorFor(drag.shape, drag.rect, drag.media)
        return
      }
      const before = drag.shape
      const moved = shapes.find((s) => s.id === before.id)
      // A drag that ends where it started changes nothing (no undo step).
      if (moved && moved.kind === 'text' && (moved.at.x !== before.at.x || moved.at.y !== before.at.y)) push({ type: 'replace', before, after: moved })
      return
    }
    const d = drawingRef.current
    drawingRef.current = null
    if (!d) return
    if (d.tool === 'eraser') {
      if (d.erased.length) push({ type: 'erase', removed: [...d.erased] })
      return
    }
    setInProgress(null)
    const finalShape = buildDraggableShape(d, d.points[d.points.length - 1] ?? d.start, colorRef.current)
    if (isEmptyShape(finalShape)) return
    if (d.tool === 'laser') {
      setLaser((l) => [...l, finalShape])
      return
    }
    setShapes((s) => [...s, finalShape])
    push({ type: 'add', shape: finalShape })
  }

  /** Pointer left the surface: a label press that hasn't moved is not a click (no editor opens). */
  function leave(): void {
    if (textDragRef.current && !textDragRef.current.moved) {
      textDragRef.current = null
      return
    }
    end()
  }

  function commitText(): void {
    const draft = textDraft
    // A cancelled draft may still blur on its way out -- never commit it.
    if (!draft || cancelledTextIdRef.current === draft.id) return
    setTextDraft(null)
    const value = draft.value.trim()
    if (draft.editing) {
      const before = draft.editing
      if (value === before.text) return
      if (!value) {
        // Emptied label: delete it (undoable).
        setShapes((s) => s.filter((x) => x.id !== before.id))
        push({ type: 'erase', removed: [before] })
        return
      }
      const after: Shape = { ...before, text: value }
      setShapes((s) => s.map((x) => (x.id === before.id ? after : x)))
      push({ type: 'replace', before, after })
      return
    }
    if (!value) return
    const shape: Shape = { id: draft.id, kind: 'text', at: draft.mediaPoint, text: value, color: draft.color, width: draft.fontSizeNative, fontSize: draft.fontSizeNative, bg: draft.bg }
    setShapes((s) => [...s, shape])
    push({ type: 'add', shape })
  }

  function undo(): void {
    const action = undoStack[undoStack.length - 1]
    if (!action) return
    setShapes((s) => applyUndo(s, action))
    setUndoStack(undoStack.slice(0, -1))
    setRedoStack([...redoStack, action])
  }

  function redo(): void {
    const action = redoStack[redoStack.length - 1]
    if (!action) return
    setShapes((s) => applyRedo(s, action))
    setRedoStack(redoStack.slice(0, -1))
    setUndoStack([...undoStack, action])
  }

  function clear(): boolean {
    if (!shapes.length) return false
    push({ type: 'erase', removed: shapes })
    setShapes([])
    return true
  }

  /** Esc: drops a label being typed or edited (an edited label keeps its old text); true when there was one. */
  function cancelText(): boolean {
    if (!textDraft) return false
    cancelledTextIdRef.current = textDraft.id
    setTextDraft(null)
    return true
  }

  /** Abandons a stroke, label drag or draft in progress (leaving draw mode). */
  function cancelInProgress(): void {
    drawingRef.current = null
    setInProgress(null)
    cancelText()
    const drag = textDragRef.current
    textDragRef.current = null
    // Abandoned mid-drag: put the label back so no move is left without a history entry.
    if (drag?.moved) setShapes((prev) => prev.map((s) => (s.id === drag.shape.id ? drag.shape : s)))
  }

  /** Merges a saved annotation's shapes in (once per recording); shapes drawn meanwhile are kept. */
  function seed(saved: Shape[]): void {
    if (seededKeyRef.current === resetKey) return
    seededKeyRef.current = resetKey
    setShapes((prev) => {
      const prevIds = new Set(prev.map((s) => s.id))
      return [...saved.filter((s) => !prevIds.has(s.id)), ...prev]
    })
  }

  /** Replaces this layer with a saved annotation's shapes (the picture was saved elsewhere): history cleared, marked seeded. */
  function replaceWithSaved(saved: Shape[]): void {
    seededKeyRef.current = resetKey
    setShapes(saved)
    setUndoStack([])
    setRedoStack([])
  }

  /** `base` as it will be once the label being typed is committed (an emptied edited label is gone). */
  function withDraft(base: Shape[]): Shape[] {
    if (!textDraft) return base
    const value = textDraft.value.trim()
    if (!value) return textDraft.editing ? base.filter((s) => s.id !== textDraft.id) : base
    const draftShape: Shape = textDraft.editing
      ? { ...textDraft.editing, text: value }
      : { id: textDraft.id, kind: 'text', at: textDraft.mediaPoint, text: value, color: textDraft.color, width: textDraft.fontSizeNative, fontSize: textDraft.fontSizeNative, bg: textDraft.bg }
    return [...base.filter((s) => s.id !== textDraft.id), draftShape]
  }

  /** This layer for Swap to hand over: a label draft is committed, a stroke or label drag in progress and laser are left out. */
  function snapshot(): DrawingSnapshot {
    const d = drawingRef.current
    const drag = textDragRef.current
    return captureSnapshot({
      shapes,
      undoStack,
      redoStack,
      seeded: resetKey !== null && seededKeyRef.current === resetKey,
      savedIds,
      draft: textDraft && cancelledTextIdRef.current !== textDraft.id ? textDraft : null,
      dragOrigin: drag?.moved ? drag.shape : null,
      erasing: d?.tool === 'eraser' ? d.erased : null
    })
  }

  return {
    shapes,
    withDraft,
    snapshot,
    laser,
    inProgress,
    textDraft,
    setTextDraft,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    savedIds,
    begin,
    move,
    end,
    leave,
    commitText,
    cancelText,
    undo,
    redo,
    clear,
    cancelInProgress,
    seed,
    replaceWithSaved,
    markSaved: (ids: string[]) => setSavedIds((prev) => new Set([...prev, ...ids])),
    isDrawing: () => drawingRef.current !== null || textDragRef.current !== null
  }
}

type SideDrawing = ReturnType<typeof useSideDrawing>
