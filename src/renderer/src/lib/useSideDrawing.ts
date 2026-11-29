import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { DrawTool, Point, Shape } from '@shared/types'
import {
  ERASER_RADIUS_PX,
  applyRedo,
  applyUndo,
  buildDraggableShape,
  clientToMediaPoint,
  computeFitScale,
  hitTestShape,
  newShapeId,
  type HistoryAction,
  type InProgressDraw
} from './drawingEngine'
import { LASER_FADE_MS } from './drawingShapes'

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
}


/**
 * One side's own drawing layer (guide §7 "Each side keeps its own drawings"),
 * for a surface with no zoom/pan: shapes, undo/redo, the stroke in progress,
 * laser strokes and a new-label draft. Cleared whenever `resetKey` changes
 * (a different recording). `savedIds` marks shapes already saved into a file.
 */
export function useSideDrawing(resetKey: number | null) {
  const [shapes, setShapes] = useState<Shape[]>([])
  const [laser, setLaser] = useState<Shape[]>([])
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([])
  const [redoStack, setRedoStack] = useState<HistoryAction[]>([])
  const [inProgress, setInProgress] = useState<Shape | null>(null)
  const [textDraft, setTextDraft] = useState<SideTextDraft | null>(null)
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const drawingRef = useRef<InProgressDraw | null>(null)
  const colorRef = useRef('#fff')

  useEffect(() => {
    setShapes([])
    setLaser([])
    setUndoStack([])
    setRedoStack([])
    setInProgress(null)
    setTextDraft(null)
    setSavedIds(new Set())
    drawingRef.current = null
  }, [resetKey])

  // Laser strokes fade, then disappear (never undoable, never saved).
  // Ticks every animation frame while any are on screen, so DrawingLayer animates the fade (like the main stage).
  useEffect(() => {
    if (!laser.length) return
    let raf = 0
    const tick = (): void => {
      const now = Date.now()
      setLaser((prev) => prev.filter((s) => s.kind === 'laser' && now - s.createdAt < LASER_FADE_MS))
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
    return { point: clientToMediaPoint(e.clientX, e.clientY, rect, { x: 0, y: 0 }, 1, scale, media.w, media.h), scale }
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

  function begin(e: ReactMouseEvent, rect: DOMRect, media: { w: number; h: number }, settings: SideDrawingSettings): void {
    const { point, scale } = toPoint(e, rect, media)
    colorRef.current = settings.color
    if (settings.tool === 'text') {
      commitText()
      setTextDraft({
        id: newShapeId(),
        screenX: e.clientX - rect.left,
        screenY: e.clientY - rect.top,
        mediaPoint: point,
        value: '',
        fontPx: settings.textSizePx,
        fontSizeNative: settings.textSizePx / scale,
        color: settings.color,
        bg: settings.textBg ? 'rgba(0,0,0,0.6)' : null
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

  function move(e: ReactMouseEvent, rect: DOMRect, media: { w: number; h: number }): void {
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

  function end(): void {
    const d = drawingRef.current
    drawingRef.current = null
    if (!d) return
    if (d.tool === 'eraser') {
      if (d.erased.length) push({ type: 'erase', removed: [...d.erased] })
      return
    }
    setInProgress(null)
    const finalShape = buildDraggableShape(d, d.points[d.points.length - 1] ?? d.start, colorRef.current)
    if (d.tool === 'laser') {
      setLaser((l) => [...l, finalShape])
      return
    }
    setShapes((s) => [...s, finalShape])
    push({ type: 'add', shape: finalShape })
  }

  function commitText(): void {
    const draft = textDraft
    setTextDraft(null)
    const value = draft?.value.trim()
    if (!draft || !value) return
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

  /** Abandons a stroke or draft in progress (leaving draw mode, Esc). */
  function cancelInProgress(): void {
    drawingRef.current = null
    setInProgress(null)
    setTextDraft(null)
  }

  const unsaved = shapes.filter((s) => !savedIds.has(s.id))

  /** Shapes plus a label still being typed (not committed, no history entry) -- for captures. */
  function peekShapes(): Shape[] {
    const value = textDraft?.value.trim()
    if (!textDraft || !value) return shapes
    return [
      ...shapes,
      { id: textDraft.id, kind: 'text', at: textDraft.mediaPoint, text: value, color: textDraft.color, width: textDraft.fontSizeNative, fontSize: textDraft.fontSizeNative, bg: textDraft.bg }
    ]
  }

  return {
    shapes,
    peekShapes,
    laser,
    inProgress,
    textDraft,
    setTextDraft,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    unsavedCount: unsaved.length,
    begin,
    move,
    end,
    commitText,
    undo,
    redo,
    clear,
    cancelInProgress,
    markSaved: (ids: string[]) => setSavedIds((prev) => new Set([...prev, ...ids])),
    isDrawing: () => drawingRef.current !== null
  }
}

export type SideDrawing = ReturnType<typeof useSideDrawing>
