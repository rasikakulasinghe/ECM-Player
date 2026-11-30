/** The last resume point actually sent to the main process. */
export interface ResumePoint {
  recordingId: number
  positionSeconds: number
}

/** Smaller position changes than this aren't worth a DB write (e.g. while paused). */
export const RESUME_MIN_DELTA_SECONDS = 1

/**
 * Whether a periodic resume save is worth sending: always for the first save or
 * a different recording, otherwise only once the position has moved by at
 * least `RESUME_MIN_DELTA_SECONDS` (so a paused video stops writing every 5 s).
 */
export function shouldSaveResume(last: ResumePoint | null, next: ResumePoint): boolean {
  if (!last || last.recordingId !== next.recordingId) return true
  return Math.abs(next.positionSeconds - last.positionSeconds) >= RESUME_MIN_DELTA_SECONDS
}
