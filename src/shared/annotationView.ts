import type { AnnotationView } from './types'

/** The sun's range the app offers (Stage and compare sliders). */
export const VIEW_PERCENT_MIN = 50
export const VIEW_PERCENT_MAX = 150

/**
 * The brightness/contrast saved with an annotation (D9), from whatever was stored or sent: null unless
 * both are finite numbers, which are kept within the sliders' range.
 */
export function parseAnnotationView(raw: unknown): AnnotationView | null {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object') return null
  const { brightness, contrast } = value as Record<string, unknown>
  if (typeof brightness !== 'number' || typeof contrast !== 'number' || !Number.isFinite(brightness) || !Number.isFinite(contrast)) return null
  const clamp = (n: number): number => Math.max(VIEW_PERCENT_MIN, Math.min(VIEW_PERCENT_MAX, Math.round(n)))
  return { brightness: clamp(brightness), contrast: clamp(contrast) }
}
