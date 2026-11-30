import type { Point } from '@shared/types'

export const ZOOM_MIN = 1
export const ZOOM_MAX = 4
export const ZOOM_STEP = 0.25
export const ZOOM_TOGGLE = 2

export const BRIGHTNESS_DEFAULT = 100
export const CONTRAST_DEFAULT = 100

/** One side's magnifier and sun (guide §7 "Magnifier, sun and Draw work on the active side"). */
export interface SideView {
  zoom: number
  /** CSS px offset of the zoomed media from the surface centre. */
  pan: Point
  brightness: number
  contrast: number
}

export const DEFAULT_SIDE_VIEW: SideView = { zoom: 1, pan: { x: 0, y: 0 }, brightness: BRIGHTNESS_DEFAULT, contrast: CONTRAST_DEFAULT }

export function clampZoom(z: number): number {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))
}

export function viewFilterCss(v: Pick<SideView, 'brightness' | 'contrast'>): string {
  return `brightness(${v.brightness}%) contrast(${v.contrast}%)`
}

/**
 * Zoom to `next`, keeping the point under the pointer (`qx`/`qy`, relative to
 * the surface centre) still; back at 1x the pan resets.
 */
export function zoomAt(view: SideView, next: number, qx: number, qy: number): SideView {
  const z = clampZoom(next)
  if (z === view.zoom) return view
  if (z === ZOOM_MIN) return { ...view, zoom: z, pan: { x: 0, y: 0 } }
  return { ...view, zoom: z, pan: { x: qx - (z / view.zoom) * (qx - view.pan.x), y: qy - (z / view.zoom) * (qy - view.pan.y) } }
}
