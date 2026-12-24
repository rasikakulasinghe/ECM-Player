/** The last resume point actually sent to the main process. */
export interface ResumePoint {
  recordingId: number
  positionSeconds: number
}

/** Smaller position changes than this aren't worth a DB write (e.g. while paused). */
const RESUME_MIN_DELTA_SECONDS = 1

/**
 * Whether a periodic resume save is worth sending: always for the first save or
 * a different recording, otherwise only once the position has moved by at
 * least `RESUME_MIN_DELTA_SECONDS` (so a paused video stops writing every 5 s).
 */
export function shouldSaveResume(last: ResumePoint | null, next: ResumePoint): boolean {
  if (!last || last.recordingId !== next.recordingId) return true
  return Math.abs(next.positionSeconds - last.positionSeconds) >= RESUME_MIN_DELTA_SECONDS
}

/**
 * The position to remember for the recording on screen, or null: only a video whose own media has loaded has
 * one. A picture, or a video still being prepared, would replace the last real position with 0 (N80).
 */
export function resumePositionOf(s: { isVideo: boolean; mediaReady: boolean; seconds: number | undefined }): number | null {
  if (!s.isVideo || !s.mediaReady || s.seconds === undefined || !Number.isFinite(s.seconds)) return null
  return s.seconds
}

/** How long a jump waits for its video to load, not counting the time the video is being prepared (N82). */
const SEEK_WAIT_MS = 15_000

/** Whether a jump asked for at `askedAt` is too old to make: the user has moved on, or the video never loaded. */
export function seekRequestExpired(s: { askedAt: number; preparing: boolean; preparedAt: number; now: number }): boolean {
  return !s.preparing && s.now - Math.max(s.askedAt, s.preparedAt) > SEEK_WAIT_MS
}

/** Whether a rejected `play()` is worth a message: not when a pause or another file merely interrupted it (N83). */
export function isPlayFailure(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name !== 'AbortError'
}
