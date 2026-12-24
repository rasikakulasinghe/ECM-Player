// The one canvas pipeline behind every frame save (C, Shift+C, Ctrl+S on either side) (F72). DOM only.
import type { Shape } from '@shared/types'
import { drawShapesToCanvas } from './drawingShapes'

export interface FrameLayer {
  source: CanvasImageSource
  width: number
  height: number
  /** CSS filter baked into the pixels (the sun), e.g. `brightness(110%) contrast(100%)`. */
  filter?: string
  /** Drawings composited on top, in the source's own pixels (laser strokes are skipped). */
  shapes?: readonly Shape[]
}

/** A canvas the size of the frame with `layer` drawn on it. Throws when the canvas can't be prepared. */
export function composeFrame(layer: FrameLayer): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = layer.width
  canvas.height = layer.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not prepare the capture.')
  ctx.filter = layer.filter ?? 'none'
  ctx.drawImage(layer.source, 0, 0, layer.width, layer.height)
  ctx.filter = 'none'
  if (layer.shapes?.length) drawShapesToCanvas(ctx, [...layer.shapes])
  return canvas
}

/** The saved drawings C puts back on a side: over the clean base they are missing; the file already has them (NT44). */
export function savedDrawingsFor(showsBase: boolean, saved: Shape[]): Shape[] | undefined {
  return showsBase ? saved : undefined
}

/** Both sides of Compare on one canvas at a shared height, each with its own filter and drawings. */
export function composeSideBySide(left: FrameLayer, right: FrameLayer): HTMLCanvasElement {
  const height = Math.round(Math.max(left.height, right.height))
  const widths = [left, right].map((side) => Math.round(side.width * (height / side.height)))
  const canvas = document.createElement('canvas')
  canvas.width = widths[0] + widths[1]
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not prepare the capture.')
  ;[left, right].forEach((side, i) => {
    const x = i === 0 ? 0 : widths[0]
    ctx.filter = side.filter ?? 'none'
    ctx.drawImage(side.source, x, 0, widths[i], height)
    ctx.filter = 'none'
    if (!side.shapes?.length) return
    // Drawn in the side's own media pixels.
    ctx.save()
    ctx.translate(x, 0)
    ctx.scale(widths[i] / side.width, height / side.height)
    drawShapesToCanvas(ctx, [...side.shapes])
    ctx.restore()
  })
  return canvas
}

/** The canvas as PNG bytes. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob.arrayBuffer()) : reject(new Error('Could not create the capture image.'))), 'image/png')
  )
}

/** `composeFrame` straight to PNG bytes. */
export function framePng(layer: FrameLayer): Promise<ArrayBuffer> {
  try {
    return canvasToPng(composeFrame(layer))
  } catch (err) {
    return Promise.reject(err)
  }
}

/** Loads a picture fresh (not the on-screen element, which may show another version or still be loading). */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load the original picture for this annotation.'))
    img.src = url
  })
}
