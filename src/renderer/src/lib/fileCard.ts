// Pure text for the file list's cards and tiles (guide §3).
import type { Recording } from '@shared/types'
import { badgeFor, type BadgeStyle } from './badge'

function two(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * `MM/DD/YYYY` for a stored ISO date or date-time. A value with a time zone (a capture's save
 * time) is shown as the local day; anything else keeps the day it names. Null when unreadable.
 */
export function formatCardDate(iso: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(T.*)?$/.exec(iso ?? '')
  if (!match) return null
  if (match[4] && /(Z|[+-]\d{2}:?\d{2})$/.test(match[4])) {
    const d = new Date(iso as string)
    if (Number.isNaN(d.getTime())) return null
    return `${two(d.getMonth() + 1)}/${two(d.getDate())}/${d.getFullYear()}`
  }
  // F60: a date that can't exist (13/45) is unreadable, not shown.
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  return `${match[2]}/${match[3]}/${match[1]}`
}

/** `mm:ss` (rounded to the second, a shorter clip shown as one); null when the length is unknown. */
export function formatCardDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null
  const total = Math.max(1, Math.round(seconds))
  return `${two(Math.floor(total / 60))}:${two(total % 60)}`
}

type CardRecording = Pick<Recording, 'kind' | 'capturedAt' | 'duration' | 'fps'>

/** A list card's second line: `date · mm:ss · fps`, or `date · Picture`; missing values are left out. */
export function cardMeta(r: CardRecording, visitDate?: string | null): string {
  const parts: (string | null)[] = [formatCardDate(r.capturedAt) ?? formatCardDate(visitDate)]
  if (r.kind === 'image') parts.push('Picture')
  else {
    parts.push(formatCardDuration(r.duration))
    parts.push(typeof r.fps === 'number' && Number.isFinite(r.fps) && r.fps > 0 ? `${Math.round(r.fps * 100) / 100} fps` : null)
  }
  return parts.filter(Boolean).join(' · ')
}

/** A grid tile's bottom-right label: the length, or "Picture"; null when a video's length is unknown. */
export function tileLabel(r: Pick<Recording, 'kind' | 'duration'>): string | null {
  return r.kind === 'image' ? 'Picture' : formatCardDuration(r.duration)
}

/** The gold chip on a saved frame: `CAPTURE f96` (frame number from the file name), else `CAPTURE`; null for other files. */
export function captureChip(r: Pick<Recording, 'source' | 'fileName'>): string | null {
  if (r.source !== 'capture') return null
  // A capture of a captured still appends `_f0`: the last non-zero number is the video frame.
  const frames = [...r.fileName.matchAll(/_f(\d+)(?![0-9A-Za-z])/g)].map((m) => m[1])
  const frame = [...frames].reverse().find((n) => Number(n) > 0) ?? frames[0]
  return frame !== undefined ? `CAPTURE f${frame}` : 'CAPTURE'
}

/** The file list's type badge: a capture shows IMG (its CAPTURE chip sits beside it); others as everywhere. */
export function cardBadge(r: Pick<Recording, 'studyType' | 'kind' | 'source'>): BadgeStyle {
  return r.source === 'capture' ? { label: 'IMG', color: 'var(--badge-img)' } : badgeFor(r)
}
