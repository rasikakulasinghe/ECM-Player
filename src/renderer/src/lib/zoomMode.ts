import type { Point } from '@shared/types'
import { ZOOM_MIN, clampZoom, zoomAt, type SideView } from './sideView'

// Guide §4 zoom mode on the main stage. Views use the same model as sideView.ts:
// the media is centred in the stage and drawn at `pan + q * zoom` for a point
// `q` (CSS px from the centre, at 1x).

/** How much one click (zoom in) or right-click (zoom out) changes the zoom in zoom mode. */
export const ZOOM_CLICK_STEP = 0.5

/** A drag smaller than this (px) on either side is a click, not a box. */
export const BOX_MIN_PX = 8

export interface Box {
  /** Top-left corner, CSS px from the stage's top-left. */
  x: number
  y: number
  w: number
  h: number
}

/** Normalised (0–1) rectangle on the mini-map, which shows the whole media. */
export interface MapRect {
  x: number
  y: number
  w: number
  h: number
}

/** True when a press-drag-release of (dx, dy) counts as a click rather than a box. */
export function isClickDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) < BOX_MIN_PX || Math.abs(dy) < BOX_MIN_PX
}

/** The view that fills a `stageW`×`stageH` stage with `box` (zoom clamped), its centre moved to the stage centre. */
export function fitBoxView(view: SideView, box: Box, stageW: number, stageH: number): SideView {
  if (!(box.w > 0) || !(box.h > 0) || !(stageW > 0) || !(stageH > 0)) return view
  const z = clampZoom(view.zoom * Math.min(stageW / box.w, stageH / box.h))
  if (z === ZOOM_MIN) return { ...view, zoom: z, pan: { x: 0, y: 0 } }
  // Box centre relative to the stage centre, then the media point under it.
  const cx = box.x + box.w / 2 - stageW / 2
  const cy = box.y + box.h / 2 - stageH / 2
  const mx = (cx - view.pan.x) / view.zoom
  const my = (cy - view.pan.y) / view.zoom
  return { ...view, zoom: z, pan: { x: -mx * z + 0, y: -my * z + 0 } }
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n))
}

/**
 * The part of the media visible on the stage, as a rectangle on the mini-map.
 * `fitW`/`fitH` are the media's on-screen size at 1x (contained in the stage).
 */
export function minimapViewport(view: SideView, stageW: number, stageH: number, fitW: number, fitH: number): MapRect {
  if (!(fitW > 0) || !(fitH > 0) || !(view.zoom > 0)) return { x: 0, y: 0, w: 1, h: 1 }
  const left = clamp01((-stageW / 2 - view.pan.x) / view.zoom / fitW + 0.5)
  const right = clamp01((stageW / 2 - view.pan.x) / view.zoom / fitW + 0.5)
  const top = clamp01((-stageH / 2 - view.pan.y) / view.zoom / fitH + 0.5)
  const bottom = clamp01((stageH / 2 - view.pan.y) / view.zoom / fitH + 0.5)
  return { x: left, y: top, w: right - left, h: bottom - top }
}

/** The pan that centres the stage on mini-map point `p` (normalised 0–1, clamped) at the view's zoom. */
export function panForMapPoint(view: SideView, p: Point, fitW: number, fitH: number): Point {
  if (view.zoom <= ZOOM_MIN) return { x: 0, y: 0 }
  const mx = (clamp01(p.x) - 0.5) * fitW
  const my = (clamp01(p.y) - 0.5) * fitH
  return { x: -mx * view.zoom + 0, y: -my * view.zoom + 0 }
}

/** A press-to-release drag in stage px (from the stage's top-left). */
export interface DragBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Zoom mode, primary button released: a click zooms in a step at the press point; a box fills the stage. */
export function boxOrClickView(view: SideView, box: DragBox, stageW: number, stageH: number): SideView {
  const dx = box.x1 - box.x0
  const dy = box.y1 - box.y0
  if (isClickDrag(dx, dy)) return zoomAt(view, view.zoom + ZOOM_CLICK_STEP, box.x0 - stageW / 2, box.y0 - stageH / 2)
  return fitBoxView(view, { x: Math.min(box.x0, box.x1), y: Math.min(box.y0, box.y1), w: Math.abs(dx), h: Math.abs(dy) }, stageW, stageH)
}

/** Zoom mode, right-click at `p` (stage px): one step out there; at 1x the pan resets. */
export function rightClickView(view: SideView, p: Point, stageW: number, stageH: number): SideView {
  return zoomAt(view, view.zoom - ZOOM_CLICK_STEP, p.x - stageW / 2, p.y - stageH / 2)
}

/** Zoom mode's Space: held + drag pans; released without a drag it is a play/pause tap. */
export interface SpaceHold {
  held: boolean
  /** A drag happened (or the hold was cancelled): its release must not toggle play. */
  used: boolean
}

export const SPACE_IDLE: SpaceHold = { held: false, used: false }

export function spacePress(s: SpaceHold): SpaceHold {
  return s.held ? s : { held: true, used: false }
}

export function spaceDrag(s: SpaceHold): SpaceHold {
  return s.held ? { held: true, used: true } : s
}

/** Ends a hold without a tap (zoom mode ended, window lost focus). */
export function spaceCancel(s: SpaceHold): SpaceHold {
  return s.held ? { held: false, used: true } : s
}

export function spaceRelease(s: SpaceHold): { next: SpaceHold; togglePlay: boolean } {
  return { next: SPACE_IDLE, togglePlay: s.held && !s.used }
}
