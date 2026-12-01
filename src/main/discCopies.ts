// Electron-free so it can be unit-tested: whether a "copy the disc to this PC first"
// folder may be removed (A-40).

export interface JobReads {
  status: string
  /** A run of this job is still in flight (running, or paused/canceled but still unwinding). */
  inFlight: boolean
  /** The files the job reads (a DICOM series' instance files, or its source file). */
  paths: readonly string[]
}

/** True when `path` is inside `folder` (case-insensitive; a trailing separator on `folder` is ignored). */
export function isUnder(folder: string, path: string): boolean {
  const base = folder.replace(/[\\/]+$/, '').toLowerCase()
  const p = path.toLowerCase()
  return p.length > base.length && p.startsWith(base) && (p[base.length] === '\\' || p[base.length] === '/')
}

/**
 * True when any job that is queued, running, or still has a run in flight reads a file under
 * `folder`. Idle paused / failed / finished jobs don't protect it (A-40 decision).
 */
export function jobsReadUnder(folder: string, jobs: readonly JobReads[]): boolean {
  return jobs.some(
    (job) => (job.status === 'queued' || job.status === 'running' || job.inFlight) && job.paths.some((path) => isUnder(folder, path))
  )
}
