import type { ConverterFormat, SourceDetails } from './types'

export type { SourceDetails }

/**
 * Rough output size (video track only -- audio isn't counted) for the Converter's one-file view (guide §17 "Check the
 * size estimate"). A bits-per-pixel model per encoder: x264 at CRF 20 ≈ 0.10
 * bpp, halving every +6 CRF; x265 needs about 60% of that. PNG ≈ 1.5 bytes
 * per pixel. Returns null when the source can't be measured or the format has
 * no sensible estimate. Always an estimate -- shown as "about".
 */
export function estimateOutputBytes(src: SourceDetails, format: ConverterFormat, quality: number, scalePercent: number): number | null {
  // F48: a scale or quality that isn't a number (an emptied field) gives no estimate, not "about NaN".
  if (!src.width || !src.height || !Number.isFinite(scalePercent) || !Number.isFinite(quality)) return null
  const scale = Math.max(0.05, scalePercent / 100)
  const pixels = src.width * src.height * scale * scale
  const fmt = format === 'same' ? (src.kind === 'image' ? 'png-still' : 'h264') : format
  if (fmt === 'png-still') return Math.round(pixels * 1.5)
  if (src.kind === 'image') return null
  if (fmt === 'png-sequence') {
    const frames = src.frameCount ?? (src.fps && src.duration ? Math.round(src.fps * src.duration) : null)
    return frames ? Math.round(frames * pixels * 1.5) : null
  }
  if (fmt !== 'h264' && fmt !== 'h265') return null
  if (!src.fps || !src.duration) return null
  const bpp = 0.1 * Math.pow(2, (20 - quality) / 6) * (fmt === 'h265' ? 0.6 : 1)
  return Math.round((bpp * pixels * src.fps * src.duration) / 8)
}
