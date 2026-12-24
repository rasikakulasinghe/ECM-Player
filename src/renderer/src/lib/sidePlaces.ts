import type { SidePlace } from './compareRules'

/** Each side tells where it stands, read at the moment of a Swap. */
const places: Partial<Record<'left' | 'right', () => SidePlace>> = {}

export function registerSidePlace(side: 'left' | 'right', read: (() => SidePlace) | null): void {
  if (read) places[side] = read
  else delete places[side]
}

export function sidePlace(side: 'left' | 'right'): SidePlace {
  return places[side]?.() ?? { live: null, pending: null }
}
