// Electron-free so it can be unit-tested: whether a "copy the disc to this PC first"
// folder may be removed (A-40).
import { dirname, resolve } from 'node:path'
import { pathKey } from './pathKey'

export interface JobReads {
  status: string
  /** A run of this job is still in flight (running, or paused/canceled but still unwinding). */
  inFlight: boolean
  /** The files the job reads (a DICOM series' instance files, or its source file). */
  paths: readonly string[]
}

/**
 * True when `path` is inside `folder`. Both are resolved first (`..`, mixed separators) and compared by
 * `pathKey`, so a differently spelt path to the same place still counts (F32). A trailing separator on
 * `folder` is ignored.
 */
export function isUnder(folder: string, path: string): boolean {
  const base = pathKey(resolve(folder)).replace(/[\\/]+$/, '')
  const p = pathKey(resolve(path))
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

/** True when `path` names one copy: a direct child of the copies folder (what the renderer may ask to remove). */
export function isCopyPath(copiesFolder: string, path: unknown): path is string {
  return typeof path === 'string' && pathKey(dirname(resolve(path))) === pathKey(copiesFolder)
}

/**
 * True when an earlier disc copy may be removed: it is not still being written, the source list holds
 * no series from it (`keepRoots`, CR-13), and no job reads from it (`isInUse`).
 */
export function mayRemoveCopy(
  copy: string,
  o: { inProgress: ReadonlySet<string>; keepRoots: readonly string[]; isInUse: (folder: string) => boolean }
): boolean {
  if (o.inProgress.has(copy) || o.keepRoots.some((root) => pathKey(root) === pathKey(copy))) return false
  return !o.isInUse(copy)
}
