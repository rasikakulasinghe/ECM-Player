import type { ConverterFormat, ConverterJobStatus, ConverterPreset } from '@shared/types'

/** A job still holding the batch: queued, running or paused (T30). */
export function isUnfinishedJob(status: ConverterJobStatus): boolean {
  return status === 'queued' || status === 'running' || status === 'paused'
}

/** The sources of an interrupted batch to re-run: those whose job didn't finish, failures included (T30). */
export function unfinishedSources<S extends { key: string }>(sources: readonly S[], jobs: readonly { sourceKey: string; status: ConverterJobStatus }[]): S[] {
  return sources.filter((s) => jobs.some((j) => j.sourceKey === s.key && (isUnfinishedJob(j.status) || j.status === 'error')))
}

/**
 * The De-identify box when Hide patient names changes under an open Converter (N72): turning hiding on
 * always ticks it; the user can untick it afterwards. Turning hiding off leaves it as it is.
 */
export function deIdentifyAfterHideChange(ticked: boolean, hidBefore: boolean, hidesNow: boolean): boolean {
  return ticked || (hidesNow && !hidBefore)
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
