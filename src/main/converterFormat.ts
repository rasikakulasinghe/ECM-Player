import type { ConverterFormat } from '@shared/types'

// What a job's resolved format means for how it is decoded and named (CR-14). Electron-free, so that
// "lossless-mkv is decoded losslessly" can be tested.

export interface FormatPlan {
  /** A DICOM series is decoded without loss. */
  lossless: boolean
  /** The copy is a video, so it has one playback speed (N33). */
  video: boolean
  /** The extension of a DICOM series' intermediate decode. */
  intermediateExt: '.mkv' | '.mp4'
  /** The output file's extension; '' for a PNG sequence, which is a folder. */
  outputExt: '.mkv' | '.mp4' | '.png' | ''
}

export function formatPlan(format: Exclude<ConverterFormat, 'same'>): FormatPlan {
  const lossless = format === 'lossless-mkv'
  const intermediateExt = lossless ? '.mkv' : '.mp4'
  const outputExt = format === 'png-still' ? '.png' : format === 'png-sequence' ? '' : intermediateExt
  return { lossless, video: outputExt === intermediateExt, intermediateExt, outputExt }
}
