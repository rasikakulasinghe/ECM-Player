import type { Recording } from '@shared/types'

export interface BadgeStyle {
  label: string
  color: string
}

// Study-type colors match across every list, grid, and player view: teal for
// echo, purple for cath, amber for stills, violet for unclassified video.
export function badgeFor(recording: Pick<Recording, 'studyType' | 'kind'>): BadgeStyle {
  if (recording.studyType === 'ECHO') return { label: 'ECHO', color: 'var(--badge-echo)' }
  if (recording.studyType === 'CATH') return { label: 'CATH', color: 'var(--badge-cath)' }
  if (recording.kind === 'image') return { label: 'IMG', color: 'var(--badge-img)' }
  return { label: 'VIDEO', color: 'var(--badge-video)' }
}
