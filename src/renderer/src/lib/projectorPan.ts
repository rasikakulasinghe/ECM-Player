import type { Point } from '@shared/types'

// The projector mirrors a zoomed view on a pane of a different size than the
// app's. Zoom pan is kept in CSS px of the pane it was made in, so it goes over
// the wire in the recording's native media pixels instead: each end converts
// with the media's own on-screen scale in its own pane. Zoom is centred on the
// pane, which is also where the media sits, so equal media-px pans show the
// same region at the same zoom.

/**
 * CSS px per native media px for media "contain"-fitted into `pane`. With
 * `upscale: false` it is capped at 1, as with `max-width/max-height: 100%`
 * media that never grows past its natural size. 1 when the size is unknown.
 */
export function mediaDisplayScale(
  pane: { width: number; height: number } | null | undefined,
  mediaW: number | undefined,
  mediaH: number | undefined,
  upscale: boolean
): number {
  if (!pane || !mediaW || !mediaH || pane.width <= 0 || pane.height <= 0) return 1
  const fit = Math.min(pane.width / mediaW, pane.height / mediaH)
  if (!Number.isFinite(fit) || fit <= 0) return 1
  return upscale ? fit : Math.min(fit, 1)
}

/** A pane's CSS-px pan as native media px. */
export function panToMedia(pan: Point, scale: number): Point {
  return { x: pan.x / scale, y: pan.y / scale }
}

/** Native-media-px pan as CSS px in a pane where the media shows at `scale`. */
export function panFromMedia(pan: Point, scale: number): Point {
  return { x: pan.x * scale, y: pan.y * scale }
}
