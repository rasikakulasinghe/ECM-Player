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
  /** `order`: the ids of all shapes before the erase, so undo puts each back in its place (N96). */
  | { type: 'erase'; removed: Shape[]; order?: readonly string[] }
  | { type: 'replace'; before: Shape; after: Shape }

export interface InProgressDraw {
  id: string
  tool: DrawTool
  start: Point
  points: Point[]
  widthNative: number
  eraserRadiusNative: number
  erased: Shape[]
  /** The ids of the shapes when an eraser stroke began. */
  order?: readonly string[]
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
      // Between the recorded points too: a fast stroke leaves them far apart (N96).
      return shape.points.some((pt, i) => distToSegment(p, shape.points[Math.max(0, i - 1)], pt) <= radius)
    case 'line':
    case 'arrow':
      return distToSegment(p, shape.from, shape.to) <= radius
    // Outlines only (F60): a point well inside a circle or rectangle doesn't touch it.
    case 'rect': {
      const a = shape.from
      const c = shape.to
      const b = { x: c.x, y: a.y }
      const d = { x: a.x, y: c.y }
      return Math.min(distToSegment(p, a, b), distToSegment(p, b, c), distToSegment(p, c, d), distToSegment(p, d, a)) <= radius
    }
    case 'circle': {
      const rx = Math.abs(shape.to.x - shape.from.x) / 2
      const ry = Math.abs(shape.to.y - shape.from.y) / 2
      if (rx === 0 || ry === 0) return distToSegment(p, shape.from, shape.to) <= radius
      const cx = (shape.from.x + shape.to.x) / 2
      const cy = (shape.from.y + shape.to.y) / 2
      // Distance to the ellipse, measured along its smaller radius: exact for a circle, close for an ellipse.
      const r = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry)
      return Math.abs(r - 1) * Math.min(rx, ry) <= radius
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
      return { id: d.id, kind: 'rect', from: d.start, to: currentPoint, color, width: d.widthNative }
    default:
      // F60: text is placed and the eraser removes; neither is dragged out -- callers handle them first.
      throw new Error(`The ${d.tool} tool does not draw a shape by dragging.`)
  }
}

/** The shapes after undoing `action`. */
export function applyUndo(shapes: readonly Shape[], action: HistoryAction): Shape[] {
  if (action.type === 'add') return shapes.filter((s) => s.id !== action.shape.id)
  if (action.type === 'replace') return shapes.map((s) => (s.id === action.after.id ? action.before : s))
  return restoreErased(shapes, action.removed, action.order)
}

/** `shapes` with `removed` back where `order` had them: directly above the nearest shape that was below. */
export function restoreErased(shapes: readonly Shape[], removed: readonly Shape[], order?: readonly string[]): Shape[] {
  if (!order) return [...shapes, ...removed]
  const result = [...shapes]
  for (const shape of [...removed].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) {
    const below = new Set(order.slice(0, order.indexOf(shape.id)))
    let at = result.length
    while (at > 0 && !below.has(result[at - 1].id)) at--
    // Nothing was below it: under the first shape that was above it, but over any that came in later (saved ones).
    if (at === 0) {
      const above = result.findIndex((s) => order.includes(s.id))
      at = above === -1 ? result.length : above
    }
    result.splice(at, 0, shape)
  }
  return result
}

/** Whether a press at `p` is on the picture: a drawing outside it would be missing from the saved file (N99). */
export function onPicture(p: Point, mediaW: number, mediaH: number): boolean {
  return p.x >= 0 && p.y >= 0 && p.x <= mediaW && p.y <= mediaH
}

/** `p`, or the nearest point on the picture. */
export function clampToPicture(p: Point, mediaW: number, mediaH: number): Point {
  return { x: Math.max(0, Math.min(mediaW, p.x)), y: Math.max(0, Math.min(mediaH, p.y)) }
}

/** The shapes after redoing `action`. */
export function applyRedo(shapes: readonly Shape[], action: HistoryAction): Shape[] {
  if (action.type === 'add') return [...shapes, action.shape]
  if (action.type === 'replace') return shapes.map((s) => (s.id === action.before.id ? action.after : s))
  const removedIds = new Set(action.removed.map((r) => r.id))
  return shapes.filter((s) => !removedIds.has(s.id))
}

/**
 * Shift held while dragging a circle or rectangle (guide §6 "a perfect circle or square"): the end point
 * that makes a square box from `start`, keeping the drag direction on each axis (T28), and staying on the
 * picture when `bounds` is given.
 */
export function squareConstrain(start: Point, point: Point, bounds?: { w: number; h: number }): Point {
  const dx = point.x - start.x
  const dy = point.y - start.y
  let side = Math.max(Math.abs(dx), Math.abs(dy))
  if (bounds) side = Math.min(side, dx < 0 ? start.x : bounds.w - start.x, dy < 0 ? start.y : bounds.h - start.y)
  return { x: start.x + (dx < 0 ? -side : side), y: start.y + (dy < 0 ? -side : side) }
}

/**
 * One eraser touch at `p`: the shapes it hits (not already erased in this stroke) and what is left.
 * `remaining` is `shapes` itself when nothing was hit (F56).
 */
export function eraseHits(shapes: readonly Shape[], alreadyErased: ReadonlySet<string>, p: Point, radius: number): { hit: Shape[]; remaining: readonly Shape[] } {
  const hit: Shape[] = []
  const remaining: Shape[] = []
  for (const s of shapes) {
    if (!alreadyErased.has(s.id) && hitTestShape(s, p, radius)) hit.push(s)
    else remaining.push(s)
  }
  return hit.length ? { hit, remaining } : { hit, remaining: shapes }
}
