/**
 * AD-11: how many transcode jobs may run at once -- `min(2, floor(cpus / 2))`
 * (never below 1) while the Projector window is closed, exactly 1 while it's
 * open so projected playback stays smooth.
 */
export function maxConcurrentJobs(cpuCount: number, projectorOpen: boolean): number {
  if (projectorOpen) return 1
  return Math.max(1, Math.min(2, Math.floor(cpuCount / 2)))
}
