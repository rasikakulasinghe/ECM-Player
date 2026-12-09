import type { VideoNote } from '@shared/types'

// Pure decisions behind the store's late-answer guards for playback and video notes (V-18, E-16, E-17, V-13).

export interface PlaybackAnswer {
  /** This is the newest playback request. */
  latest: boolean
  /** The recording it was for is still the selected one. */
  stillSelected: boolean
  path?: string
  error?: string
}

/** What a finished playback request may write: nothing when it is stale, else the path or the error. */
export function playbackAnswerPatch(a: PlaybackAnswer): { playbackPath: string } | { playbackError: string } | null {
  if (!a.latest || !a.stillSelected) return null
  if (a.error !== undefined) return { playbackError: a.error }
  if (a.path !== undefined) return { playbackPath: a.path }
  return null
}

/** The spinner is cleared only by the newest request: an older one finishing late must not hide a newer one's loading. */
export function mayClearPlaybackLoading(latest: boolean): boolean {
  return latest
}

export interface VideoNotesAnswer {
  latest: boolean
  stillSelected: boolean
  /** The notes the list call returned, or null when it failed. */
  loaded: VideoNote[] | null
  /** The recording the notes currently shown belong to. */
  shownFor: number | null
  requestedFor: number
}

/**
 * What to do with a finished notes load: `{ notes }` replaces the list, `null` leaves it. A failed reload
 * of the same recording keeps its notes; a failed load of another recording shows none.
 */
export function videoNotesAfterLoad(a: VideoNotesAnswer): { notes: VideoNote[] } | null {
  if (!a.latest || !a.stillSelected) return null
  if (a.loaded) return { notes: a.loaded }
  return a.shownFor === a.requestedFor ? null : { notes: [] }
}
