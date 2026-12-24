import type { Annotation } from '@shared/types'
import type { FrameLayer } from './frameCapture'

export interface AnnotatedSave {
  /** Overwrites the annotated picture on screen; otherwise a new picture is made. */
  inPlace: boolean
  /** The clean picture to draw on, loaded fresh; null: the frame or picture on screen. */
  basePath: string | null
  /** The version the drawings started from: main refuses to overwrite a newer one. */
  expectedUpdatedAt: string | null
  /** What is saved, and the clean frame kept beside it for later editing (null: the picture is its own). */
  layers: (frame: FrameLayer) => { picture: FrameLayer; clean: FrameLayer | null }
}

/** How Ctrl+S saves one side's drawings (NT36). `token`: the version this side holds of the recording's saved drawings. */
export function annotatedSavePlan(s: { isPicture: boolean; recordingId: number; annotation: Annotation | null; token: string | null }): AnnotatedSave {
  const saved = s.isPicture && s.annotation?.recordingId === s.recordingId ? s.annotation : null
  return {
    inPlace: saved !== null,
    // Never the file on screen: its drawings and brightness are burned in.
    basePath: saved?.basePath ?? null,
    expectedUpdatedAt: saved ? s.token : null,
    // The clean frame has no brightness in it: later edits would apply it a second time.
    layers: (frame) => ({ picture: frame, clean: s.isPicture ? null : { source: frame.source, width: frame.width, height: frame.height } })
  }
}
