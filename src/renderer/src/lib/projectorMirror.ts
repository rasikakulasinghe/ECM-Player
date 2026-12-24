// Pure rules for the projector mirror: how its <video> follows the Stage (BUG-REVIEW A-67), which
// recording it shows, and what it is sent while the Stage can't mirror live.
import type { ProjectorSyncPayload, Shape } from '@shared/types'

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
  /** It played to its end; `elDuration` is its length. */
  elEnded?: boolean
  elDuration?: number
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
    // It ended a moment before the Stage: playing it again would flash its first frames (N106).
    // Not when the Stage has looped back, which in a very short clip is near the end too.
    const length = input.elDuration ?? 0
    if (input.elEnded && (target === null || (length - target <= PLAYING_DRIFT_SECONDS && target >= length / 2))) return { seekTo: null, play: null }
    const drifted = target !== null && Math.abs(input.elTime - target) > PLAYING_DRIFT_SECONDS
    return { seekTo: drifted ? target : null, play: input.elPaused ? true : null }
  }
  const tolerance = input.fps ? 1 / input.fps : 0.04
  const off = target !== null && Math.abs(input.elTime - target) > tolerance
  return { seekTo: off ? target : null, play: input.elPaused ? null : false }
}

/**
 * Sets a video's playback speed. The default rate is set too: loading a source resets the rate to it.
 */
export function applyPlaybackSpeed(el: { playbackRate: number; defaultPlaybackRate: number } | null, speed: number | undefined): void {
  if (!el) return
  const rate = speed && speed > 0 ? speed : 1
  el.defaultPlaybackRate = rate
  el.playbackRate = rate
}

/**
 * The recording the projector window shows: the one it opened with until the first sync, then whatever
 * the latest sync names. Null (black) when no recording is selected.
 */
export function shownRecordingId(openedWithId: number, sync: ProjectorSyncPayload | null): number | null {
  if (sync?.idle) return null
  const id = sync?.recordingId ?? openedWithId
  // A window opened with a missing or garbled id stays black instead of asking for it (CR-46).
  return Number.isInteger(id) && id > 0 ? id : null
}

/** What the projector button / U does: close an open window, open one on the selection, or nothing. */
export function projectorToggle(open: boolean, hasRecording: boolean): 'close' | 'open' | null {
  if (open) return 'close'
  return hasRecording ? 'open' : null
}

/** What changes when the window's open state does: closing also lifts blank. */
export function projectorOpenPatch(open: boolean): { projectorOpen: boolean; projectorBlank?: boolean } {
  return open ? { projectorOpen: true } : { projectorOpen: false, projectorBlank: false }
}

/** K: the new blank state, or null when there is no window to blank. */
export function blankToggle(open: boolean, blank: boolean): boolean | null {
  return open ? !blank : null
}

/** Sends syncs only while the window is open, remembering the last one; `forget` when it closes. */
export function createSyncMemory(push: (payload: ProjectorSyncPayload) => void, isOpen: () => boolean) {
  let last: ProjectorSyncPayload | null = null
  return {
    send(payload: ProjectorSyncPayload): void {
      // A queued frame can fire after a close: it must not be remembered for the next window.
      if (!isOpen()) return
      last = payload
      push(payload)
    },
    last: (): ProjectorSyncPayload | null => last,
    forget(): void {
      last = null
    }
  }
}

/** `live()` only while the view state belongs to the file shown; just after a switch, `fallback`. */
export function whenOwned<T>(ownerId: number | null, shownId: number | null, live: () => T, fallback: T): T {
  return ownerId === shownId ? live() : fallback
}

interface StillInput {
  recordingId: number
  frame: number
  hidePatientNames: boolean
  imageVersion?: number
  speed: number
}

/** A recording shown paused at `frame` with a default view and nothing drawn. */
export function stillPayload({ recordingId, frame, hidePatientNames, imageVersion, speed }: StillInput): ProjectorSyncPayload {
  return {
    recordingId,
    frame,
    zoom: 1,
    pan: { x: 0, y: 0 },
    brightness: 100,
    contrast: 100,
    shapes: [],
    inProgress: null,
    playing: false,
    hidePatientNames,
    imageVersion,
    speed,
    compare: null
  }
}

/** No recording selected: the projector shows black. */
export function idlePayload(hidePatientNames: boolean): ProjectorSyncPayload {
  return { idle: true, frame: 0, zoom: 1, pan: { x: 0, y: 0 }, brightness: 100, contrast: 100, shapes: [], playing: false, hidePatientNames, speed: 1 }
}

// A laser stroke fades only while new syncs arrive: left in a frozen picture it would stay for good.
const withoutLaser = (shapes: Shape[]): Shape[] => shapes.filter((s) => s.kind !== 'laser')

/**
 * The last live sync, paused (at the given positions, when known) for while the Stage is away. A side
 * whose drawings were discarded on the way out shows its file alone (saved drawings are in the file).
 */
export function frozenPayload(
  last: ProjectorSyncPayload,
  at: { time?: number; frame?: number; compareTime?: number; discardLeft?: boolean; discardRight?: boolean } = {}
): ProjectorSyncPayload {
  const compare = last.compare
  return {
    ...last,
    playing: false,
    inProgress: null,
    shapes: at.discardLeft ? [] : withoutLaser(last.shapes),
    ...(at.discardLeft ? { baseImagePath: null, burnedShapeIds: undefined } : {}),
    time: at.time ?? last.time,
    frame: at.frame ?? last.frame,
    compare: compare
      ? {
          ...compare,
          playing: false,
          time: at.compareTime ?? compare.time,
          shapes: at.discardRight ? [] : withoutLaser(compare.shapes),
          ...(at.discardRight ? { baseImagePath: null, burnedShapeIds: undefined } : {})
        }
      : compare
  }
}

/** What to send while another tab is open: black, the frozen last picture, or (a file it never mirrored) a still of it. */
export function awayPayload(input: {
  last: ProjectorSyncPayload | null
  selectedId: number | null
  frame: number
  hidePatientNames: boolean
  imageVersion?: number
  speed: number
}): ProjectorSyncPayload {
  const { last, selectedId, frame, hidePatientNames, imageVersion, speed } = input
  if (selectedId === null) return idlePayload(hidePatientNames)
  if (last && !last.idle && last.recordingId === selectedId) return { ...frozenPayload(last), hidePatientNames, imageVersion, speed }
  return stillPayload({ recordingId: selectedId, frame, hidePatientNames, imageVersion, speed })
}

/**
 * The drawings the projector puts over the main side (T39): the synced shapes plus the stroke in progress.
 * While the pristine base failed and the annotated file stands in for it, its saved shapes are already
 * burned in, so only the unsaved ones are drawn (E-89).
 */
export function projectorShapes(payload: (Pick<ProjectorSyncPayload, 'shapes' | 'baseImagePath' | 'burnedShapeIds'> & Partial<Pick<ProjectorSyncPayload, 'inProgress'>>) | null, failedBaseSrc: string | null): Shape[] {
  if (!payload) return []
  const usingFallback = !!payload.baseImagePath && failedBaseSrc === payload.baseImagePath
  const burned = new Set(payload.burnedShapeIds ?? [])
  const base = usingFallback ? payload.shapes.filter((s) => !burned.has(s.id)) : payload.shapes
  return payload.inProgress ? [...base, payload.inProgress] : base
}

/** Which image of a picture one side of the projector loads, and whether it is there yet. */
export function mirroredPicture(s: { fileSrc: string | null; baseSrc: string | null; failedBase: boolean; loadedSrc: string | null; failedSrc: string | null }): {
  src: string | null
  /** `src` is the clean base; once `ready`, it is what is painted. */
  base: boolean
  /** The image on screen is the wanted one: until then the drawings stay the ones that go with it. */
  ready: boolean
  /** Nothing to show: say so instead of a broken picture. */
  failed: boolean
} {
  const base = s.fileSrc !== null && s.baseSrc !== null && !s.failedBase
  const src = base ? s.baseSrc : s.fileSrc
  return { src, base, ready: src !== null && src === s.loadedSrc, failed: src !== null && src === s.failedSrc }
}
