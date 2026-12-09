// Pure text/number helpers for the Video Player's stage overlay and play bar (guide §3–§4).

/** `mm:ss.cc`, e.g. 9 → `00:09.00`, 75.5 → `01:15.50`; anything not a finite non-negative number → `00:00.00`. */
export function formatTime(t: number): string {
  const cs = Number.isFinite(t) && t > 0 ? Math.round(t * 100) : 0
  const m = Math.floor(cs / 6000)
  const s = ((cs % 6000) / 100).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

/** Where `time` sits on the time line, 0–100 (0 when the length is unknown). */
export function seekPercent(time: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(time)) return 0
  return Math.max(0, Math.min(100, (time / duration) * 100))
}

export interface StageInfoInput {
  patientId: string | null | undefined
  isImage: boolean
  frame: number
  frameCount: number | null | undefined
  fps: number | null | undefined
}

function positive(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}

/** The stage's top-left info line: `204817 · Frame 0 / 450 · 50 fps`, or `204817 · Still image`; missing parts are left out. */
export function stageInfoLine({ patientId, isImage, frame, frameCount, fps }: StageInfoInput): string {
  const parts: string[] = []
  if (patientId) parts.push(patientId)
  if (isImage) {
    parts.push('Still image')
  } else {
    if (positive(frameCount)) parts.push(`Frame ${Number.isFinite(frame) && frame > 0 ? Math.round(frame) : 0} / ${frameCount}`)
    if (positive(fps)) parts.push(`${Math.round(fps * 100) / 100} fps`)
  }
  return parts.join(' · ')
}

/** The time at `fraction` (clamped 0–1) of the time line; 0 for an unknown or non-positive length. */
export function timeAtFraction(fraction: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0
  const f = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0
  return f * duration
}

/** Seconds Page Up / Page Down move on the time line. */
export const SLIDER_PAGE_SECONDS = 5

/**
 * The time a time-line key seeks to (Home, End, Page Up/Down), clamped to
 * [0, duration]; null for any other key (← / → are the Stage's frame steps).
 */
export function sliderKeySeek(key: string, currentTime: number, duration: number): number | null {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 0
  const t = Number.isFinite(currentTime) ? currentTime : 0
  let next: number
  if (key === 'Home') next = 0
  else if (key === 'End') next = d
  else if (key === 'PageUp') next = t + SLIDER_PAGE_SECONDS
  else if (key === 'PageDown') next = t - SLIDER_PAGE_SECONDS
  else return null
  return Math.max(0, Math.min(d, next))
}
