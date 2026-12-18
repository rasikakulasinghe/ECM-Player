import type { DrawTool, Point, Shape } from '@shared/types'
import { LASER_COLOR, textBox } from './drawingShapes'

// Pure drawing engine shared by the main stage and the compare pane (guide §7
// "Each side keeps its own drawings"): ids, screen->media mapping, hit tests,
// shape building and undo/redo application. No React state lives here.

export const ERASER_RADIUS_PX = 14
/** Screen px a press on a text label must travel before it becomes a move instead of a click-to-edit. */
export const TEXT_DRAG_THRESHOLD_PX = 3

export const TOOL_BY_DIGIT: Record<string, DrawTool> = {
  '1': 'pen',
  '2': 'line',
  '3': 'arrow',
  '4': 'circle',
  '5': 'rect',
  '6': 'text',
  '7': 'laser',
  '8': 'eraser'
}

export type HistoryAction =
  | { type: 'add'; shape: Shape }
  | { type: 'erase'; removed: Shape[] }
  | { type: 'replace'; before: Shape; after: Shape }

export interface InProgressDraw {
  id: string
  tool: DrawTool
  start: Point
  points: Point[]
  widthNative: number
  eraserRadiusNative: number
  erased: Shape[]
}

let shapeIdSeq = 0
export function newShapeId(): string {
  shapeIdSeq += 1
  return `shape_${Date.now()}_${shapeIdSeq}`
}

/** How much a 1-native-pixel stroke is shown on screen right now: min(container/media) per axis, "contain" fit, same as the <video>/<img> element's own sizing and the SVG overlay's `preserveAspectRatio`. */
export function computeFitScale(containerRect: { width: number; height: number }, mediaW: number, mediaH: number, upscale = true): number {
  if (!mediaW || !mediaH) return 1
  const fit = Math.min(containerRect.width / mediaW, containerRect.height / mediaH) || 1
  // F63: the main stage shows media contained but never enlarged, so its pointer mapping must not enlarge either.
  return upscale ? fit : Math.min(fit, 1)
}

/** Converts a mouse event's screen position into the recording's native media pixel space, accounting for the stage's current pan/zoom. */
export function clientToMediaPoint(
  clientX: number,
  clientY: number,
  containerRect: { left: number; top: number; width: number; height: number },
  pan: Point,
  zoom: number,
  scale: number,
  mediaW: number,
  mediaH: number
): Point {
  const qx = clientX - containerRect.left - containerRect.width / 2
  const qy = clientY - containerRect.top - containerRect.height / 2
  const localX = (qx - pan.x) / zoom
  const localY = (qy - pan.y) / zoom
  return { x: mediaW / 2 + localX / scale, y: mediaH / 2 + localY / scale }
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function hitTestShape(shape: Shape, p: Point, radius: number): boolean {
  switch (shape.kind) {
    case 'pen':
    case 'laser':
      return shape.points.some((pt) => Math.hypot(pt.x - p.x, pt.y - p.y) <= radius)
    case 'line':
    case 'arrow':
      return distToSegment(p, shape.from, shape.to) <= radius
    case 'circle':
    case 'rect': {
      const minX = Math.min(shape.from.x, shape.to.x) - radius
      const maxX = Math.max(shape.from.x, shape.to.x) + radius
      const minY = Math.min(shape.from.y, shape.to.y) - radius
      const maxY = Math.max(shape.from.y, shape.to.y) + radius
      return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY
    }
    case 'text': {
      const box = textBox(shape)
      return p.x >= box.x - radius && p.x <= box.x + box.width + radius && p.y >= box.y - radius && p.y <= box.y + box.height + radius
    }
    default:
      return false
  }
}

/** A click without movement leaves a shape nobody can see: it must not be kept, or count as unsaved (CR-42). */
export function isEmptyShape(shape: Shape): boolean {
  switch (shape.kind) {
    case 'pen':
    case 'laser':
      return !shape.points.some((p) => p.x !== shape.points[0].x || p.y !== shape.points[0].y)
    case 'line':
    case 'arrow':
      return shape.from.x === shape.to.x && shape.from.y === shape.to.y
    // An SVG ellipse or rectangle with no width or no height draws nothing.
    case 'circle':
    case 'rect':
      return shape.from.x === shape.to.x || shape.from.y === shape.to.y
    default:
      return false
  }
}

export function buildDraggableShape(d: InProgressDraw, currentPoint: Point, color: string): Shape {
  switch (d.tool) {
    case 'pen':
      return { id: d.id, kind: 'pen', points: d.points, color, width: d.widthNative }
    case 'laser':
      return { id: d.id, kind: 'laser', points: d.points, color: LASER_COLOR, width: d.widthNative, createdAt: Date.now() }
    case 'line':
      return { id: d.id, kind: 'line', from: d.start, to: currentPoint, color, width: d.widthNative }
    case 'arrow':
      return { id: d.id, kind: 'arrow', from: d.start, to: currentPoint, color, width: d.widthNative }
    case 'circle':
      return { id: d.id, kind: 'circle', from: d.start, to: currentPoint, color, width: d.widthNative }
    case 'rect':
    default:
      return { id: d.id, kind: 'rect', from: d.start, to: currentPoint, color, width: d.widthNative }
  }
}

/** The shapes after undoing `action`. */
export function applyUndo(shapes: readonly Shape[], action: HistoryAction): Shape[] {
  if (action.type === 'add') return shapes.filter((s) => s.id !== action.shape.id)
  if (action.type === 'replace') return shapes.map((s) => (s.id === action.after.id ? action.before : s))
  return [...shapes, ...action.removed]
}

/** The shapes after redoing `action`. */
export function applyRedo(shapes: readonly Shape[], action: HistoryAction): Shape[] {
  if (action.type === 'add') return [...shapes, action.shape]
  if (action.type === 'replace') return shapes.map((s) => (s.id === action.before.id ? action.after : s))
  const removedIds = new Set(action.removed.map((r) => r.id))
  return shapes.filter((s) => !removedIds.has(s.id))
}
