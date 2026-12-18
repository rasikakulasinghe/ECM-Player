import type { ConverterJobOptions, ConverterJobState } from '@shared/types'

/** Shown on a running job between Pause and its run actually stopping. */
export const STOPPING = 'Pausing…'
export const PAUSED_NOTE = 'Paused — resuming starts this file from the beginning.'
/** Shown when Resume is pressed while the run is still stopping. */
export const RESUME_PENDING = 'Resumes as soon as it has stopped…'

/** What the user asked a run to do while it was in flight. */
export interface StopRequest {
  pause: boolean
  cancel: boolean
  /** Resume was pressed while the run was still stopping. */
  resumeWhenStopped: boolean
}

/** A batch saved before CR-14 may ask for the removed `dicom-jpegls` format: it runs as `lossless-mkv`. */
export function normaliseRestoredOptions<T extends Pick<ConverterJobOptions, 'format'>>(options: T): T {
  return (options.format as string) === 'dicom-jpegls' ? { ...options, format: 'lossless-mkv' } : options
}

/**
 * A job saved mid-stop carries the transient "Pausing…" / "Resumes as soon as…" text.
 * After a restart nothing is running or stopping any more: a job left `running` by a crash and
 * a pause with a pending Resume go back to `queued`, a plain pause shows the ordinary paused note.
 */
export function normaliseRestoredJob<T extends Pick<ConverterJobState, 'status' | 'message' | 'options'> & { progressPct?: number }>(saved: T): T {
  const job = saved.options ? { ...saved, options: normaliseRestoredOptions(saved.options) } : saved
  if (job.status === 'running') return { ...job, status: 'queued', progressPct: 0, message: null }
  if (job.status !== 'paused') return job
  // F21: it restarts from the beginning, so its old percentage must not show.
  if (job.message === RESUME_PENDING) return { ...job, status: 'queued', progressPct: 0, message: null }
  if (job.message === STOPPING) return { ...job, message: PAUSED_NOTE }
  return job
}

type SettledJob = Pick<ConverterJobState, 'status' | 'progressPct' | 'message'>

/**
 * Applies a finished run's stop request to its job (BUG-REVIEW A-24/E-34/E-35).
 * Cancel beats Pause, and both beat whatever the run itself ended as
 * (`done`, `error`, `skipped`): a run that fails, or finishes, after the user
 * stopped it still ends as the user asked. A pause with a pending Resume goes
 * straight back to `queued`. With no stop requested the job is left as is.
 * Returns true when a stop was applied (the caller then discards the output).
 */
export function settleStoppedRun(job: SettledJob, stop: StopRequest): boolean {
  if (stop.cancel) {
    job.status = 'canceled'
    job.progressPct = 0
    job.message = null
    return true
  }
  if (stop.pause) {
    job.progressPct = 0
    if (stop.resumeWhenStopped) {
      job.status = 'queued'
      job.message = null
    } else {
      job.status = 'paused'
      job.message = PAUSED_NOTE
    }
    return true
  }
  return false
}
