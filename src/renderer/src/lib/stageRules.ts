// Pure decisions behind Stage.tsx (T26, T27, F66, F70), so they can be tested without React.

/** Play all's picture time when Settings holds nothing usable (F70). */
export const DEFAULT_PLAY_ALL_PICTURE_SECONDS = 5

/** How long Play all shows a picture: the setting when it is a positive number, else the default (F70). */
export function playAllPictureSeconds(setting: unknown): number {
  return typeof setting === 'number' && Number.isFinite(setting) && setting > 0 ? setting : DEFAULT_PLAY_ALL_PICTURE_SECONDS
}

export type LeaveReason = 'navigate' | 'close'

/**
 * The leave prompt's pending switch after another one arrives (T26): the first switch is kept, so a
 * later automatic one (Play all advancing behind the prompt) can't replace the user's own choice;
 * closing the app replaces whatever was pending.
 */
export function leavePromptAfter<T extends { reason: LeaveReason }>(pending: T | null, next: T): T {
  if (next.reason === 'close') return next
  return pending ?? next
}

/** The Stage's Esc layers, closed one per press, innermost first (T27). */
export type StageEscLayer = 'brightness' | 'rightLabel' | 'label' | 'drawMenu' | 'drawMode' | 'fullscreen' | 'zoomMode' | 'rightZoom' | 'zoom' | null

export interface StageEscState {
  /** Settings, the leave prompt or a menu has Esc to itself. */
  othersFirst: boolean
  brightnessOpen: boolean
  drawMode: boolean
  rightLabel: boolean
  label: boolean
  drawMenu: boolean
  fullscreen: boolean
  zoomMode: boolean
  rightActive: boolean
  rightZoomed: boolean
  zoomed: boolean
}

/** Which Stage layer this Esc closes, or null to let it through (to App's own Escape). */
export function stageEscLayer(s: StageEscState): StageEscLayer {
  if (s.othersFirst) return null
  if (s.brightnessOpen) return 'brightness'
  if (s.drawMode && s.rightLabel) return 'rightLabel'
  if (s.drawMode && s.label) return 'label'
  if (s.drawMode && s.drawMenu) return 'drawMenu'
  if (s.drawMode) return 'drawMode'
  if (s.fullscreen) return 'fullscreen'
  if (s.zoomMode && !s.rightActive) return 'zoomMode'
  if (s.rightActive && s.rightZoomed) return 'rightZoom'
  if (s.zoomed) return 'zoom'
  return null
}

/**
 * Which side a key acts on (guide §7 "the side with the blue border is the one your keys act on", F66).
 * `transport` is for play, step and stop: while the two sides are linked the left drives both, so it
 * stays on the left; `recording` is for what belongs to a recording (a video note, a capture).
 */
export function keySide(s: { compareOpen: boolean; activePane: 0 | 1; hasRight: boolean; linkActive: boolean }): { recording: 'left' | 'right'; transport: 'left' | 'right' } {
  const right = s.compareOpen && s.activePane === 1 && s.hasRight
  return { recording: right ? 'right' : 'left', transport: right && !s.linkActive ? 'right' : 'left' }
}
