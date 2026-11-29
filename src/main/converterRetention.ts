import type { ConverterJobStatus } from '@shared/types'

export const RETAINED_FINISHED_JOBS = 50
const FINISHED_STATUSES = new Set<ConverterJobStatus>(['done', 'skipped', 'canceled'])

/**
 * Returns `queue` without its oldest finished/skipped/canceled jobs beyond the
 * most recent `keep`. `error` jobs (and queued/running ones) are never
 * dropped, so a failed conversion stays visible until the user acts on it.
 */
export function retainRecentFinishedJobs<J extends { id: string; status: ConverterJobStatus }>(queue: J[], keep = RETAINED_FINISHED_JOBS): J[] {
  const finished = queue.filter((j) => FINISHED_STATUSES.has(j.status))
  if (finished.length <= keep) return queue
  const toDrop = new Set(finished.slice(0, finished.length - keep).map((j) => j.id))
  return queue.filter((j) => !toDrop.has(j.id))
}
