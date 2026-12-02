// Pure rule for how the projector's own <video> follows the Stage (BUG-REVIEW A-67).

export interface MirrorInput {
  /** The Stage is playing. */
  playing: boolean
  /** The Stage's position in seconds, when it sent one. */
  time: number | null | undefined
  /** The Stage's frame; used with `fps` when no time was sent. */
  frame: number
  fps: number | null | undefined
  /** The projector video's position and state. */
  elTime: number
  elPaused: boolean
}

export interface MirrorPlan {
  /** Seek the video to this time, or null to leave it. */
  seekTo: number | null
  /** true = start playing, false = pause, null = leave as is. */
  play: boolean | null
}

/** While playing, the video runs on its own and is corrected only when it drifts this far. */
const PLAYING_DRIFT_SECONDS = 0.4

/**
 * What the projector video should do for the latest sync: while the Stage plays, play too and only
 * correct a drift past `PLAYING_DRIFT_SECONDS`; while it is paused, pause and land on its exact frame.
 */
export function planMirror(input: MirrorInput): MirrorPlan {
  const target = typeof input.time === 'number' && Number.isFinite(input.time) ? input.time : input.fps ? input.frame / input.fps : null
  if (input.playing) {
    const drifted = target !== null && Math.abs(input.elTime - target) > PLAYING_DRIFT_SECONDS
    return { seekTo: drifted ? target : null, play: input.elPaused ? true : null }
  }
  const tolerance = input.fps ? 1 / input.fps : 0.04
  const off = target !== null && Math.abs(input.elTime - target) > tolerance
  return { seekTo: off ? target : null, play: input.elPaused ? null : false }
}

/**
 * The recording the projector should switch to for the latest sync: the Stage's recording when it differs
 * from the one shown (Swap keeps the window open), else null (stay).
 */
export function recordingToSwitchTo(shownId: number, syncedId: number | undefined): number | null {
  return syncedId !== undefined && syncedId !== shownId ? syncedId : null
}
