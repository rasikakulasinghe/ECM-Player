import type { ConverterBatch, ConverterFormat, ConverterJobStatus, ConverterPreset, ConverterQueueState } from '@shared/types'

/** A job still holding the batch: queued, running or paused (T30). */
export function isUnfinishedJob(status: ConverterJobStatus): boolean {
  return status === 'queued' || status === 'running' || status === 'paused'
}

/**
 * An interrupted queue as the batches to run again: the sources whose job didn't finish, failures included
 * (T30), each with the options and folder its own job was queued with (N30). The queue can hold jobs of
 * several batches, and using the newest one's settings for all lost De-identify. A job saved without its
 * own values has the queue's.
 */
export function resumeGroups(state: ConverterQueueState): ConverterBatch[] {
  const sources = new Map(state.sources.map((s) => [s.key, s]))
  const groups = new Map<string, ConverterBatch>()
  for (const job of state.jobs) {
    if (!isUnfinishedJob(job.status) && job.status !== 'error') continue
    const source = sources.get(job.sourceKey)
    if (!source) continue
    // One job per source, as in the live queue.
    sources.delete(job.sourceKey)
    const options = job.options ?? state.options
    const destinationFolder = job.destination ?? state.destinationFolder
    const key = JSON.stringify([destinationFolder, Object.entries(options).sort(([a], [b]) => (a < b ? -1 : 1))])
    const group = groups.get(key)
    if (group) group.sources.push(source)
    else groups.set(key, { sources: [source], destinationFolder, options })
  }
  return [...groups.values()]
}

/**
 * The saved queue when it is a batch a previous session left unfinished, else null (N126). Any job in the
 * live queue means the saved one is this session's own, also when all of them have ended.
 */
export function interruptedBatch(live: readonly unknown[], saved: ConverterQueueState | null): ConverterQueueState | null {
  return live.length > 0 ? null : saved
}

/**
 * The De-identify box when Hide patient names changes under an open Converter (N72): turning hiding on
 * always ticks it; the user can untick it afterwards. Turning hiding off leaves it as it is.
 */
export function deIdentifyAfterHideChange(ticked: boolean, hidBefore: boolean, hidesNow: boolean): boolean {
  return ticked || (hidesNow && !hidBefore)
}

/**
 * What the Converter's right side shows. The one-file preview gives way only to a batch still going (F83);
 * the job list stays as long as there are jobs, as errors, Retry and Open copy are only there (N124).
 */
export function converterPane(jobs: readonly { status: ConverterJobStatus }[], oneSource: boolean): { preview: boolean; list: boolean; hint: boolean } {
  const list = jobs.length > 0
  const preview = oneSource && !jobs.some((j) => isUnfinishedJob(j.status))
  return { preview, list, hint: !preview && !list }
}

/** Job statuses as the queue shows them (F83: not the raw values). */
export const JOB_STATUS_LABELS: Record<ConverterJobStatus, string> = {
  queued: 'Waiting',
  running: 'Converting',
  paused: 'Paused',
  done: 'Done',
  error: 'Failed',
  skipped: 'Skipped',
  canceled: 'Canceled'
}

export interface PresetState {
  preset: ConverterPreset
  format: ConverterFormat
}

export type PresetAction =
  | { kind: 'preset'; id: ConverterPreset }
  | { kind: 'format'; id: ConverterFormat }
  /** The last DICOM source was removed: the lossless archive no longer applies (E-57). */
  | { kind: 'no-dicom' }

/**
 * How the preset and the format follow each other (T31): the lossless preset is the lossless MKV format,
 * choosing a format by hand makes the lossless preset "custom", and without DICOM sources neither stays.
 * The preset's quality and size are applied by the caller.
 */
export function nextPresetState(state: PresetState, action: PresetAction): PresetState {
  switch (action.kind) {
    case 'preset':
      return {
        preset: action.id,
        format: action.id === 'lossless' ? 'lossless-mkv' : state.format === 'lossless-mkv' ? 'same' : state.format
      }
    case 'format':
      return {
        format: action.id,
        preset: action.id === 'lossless-mkv' ? 'lossless' : state.preset === 'lossless' ? 'custom' : state.preset
      }
    case 'no-dicom':
      if (state.preset === 'lossless') return nextPresetState(state, { kind: 'preset', id: 'visually-lossless' })
      return state.format === 'lossless-mkv' ? { ...state, format: 'same' } : state
  }
}
