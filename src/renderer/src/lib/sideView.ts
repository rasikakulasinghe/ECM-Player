import type { AnnotationView, Point } from '@shared/types'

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

// An annotated picture has two images: the file, with its saved brightness/contrast and drawings already in
// it, and the clean base it was made from (N84).

/**
 * Whether the clean base is shown instead of the file: while drawing, and when the brightness or contrast is
 * not the saved one. Brightening clips pixels for good, so the file can't be corrected to another value.
 * `seeded`: this side has taken the saved values; before that its own say nothing.
 */
export function wantsCleanBase(input: { drawing: boolean; seeded: boolean; view: AnnotationView; savedView: AnnotationView | null | undefined }): boolean {
  const saved = input.savedView ?? DEFAULT_SIDE_VIEW
  return input.drawing || (input.seeded && (input.view.brightness !== saved.brightness || input.view.contrast !== saved.contrast))
}

/** The filter over the image painted now: none over a file that already has the brightness in it, else the full one. */
export function pictureFilterCss(view: AnnotationView, shown: { base: boolean; viewInFile: boolean }): string {
  return shown.viewInFile && !shown.base ? 'none' : viewFilterCss(view)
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

/**
 * The brightness/contrast a side takes from the annotation it just read, or null to leave its own alone: once per
 * recording (D9). Asked apart from the drawings, which Swap hands over without their brightness (N85).
 */
export function savedViewToTake(seededFor: number | null, annotation: { recordingId: number; view?: AnnotationView | null }): AnnotationView | null {
  return seededFor === annotation.recordingId ? null : (annotation.view ?? null)
}

/** `pan` kept so the zoomed picture (`fitW` x `fitH` at 1x) still fills the surface, or stays centred where it is smaller (N97). */
export function limitPan(pan: Point, zoom: number, surface: { w: number; h: number }, fitW: number, fitH: number): Point {
  const limit = (value: number, picture: number, room: number): number => {
    const most = Math.max(0, (picture * zoom - room) / 2)
    return Math.max(-most, Math.min(most, value)) + 0
  }
  return { x: limit(pan.x, fitW, surface.w), y: limit(pan.y, fitH, surface.h) }
}
