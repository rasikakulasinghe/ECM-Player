import { unreadableSourcesMessage } from './patientSearch'

/** What the Sources and Search panels say about scans: several can run at once (N117). */
export interface ScanStatus {
  running: number
  /** Sources the last scan of each could not read. */
  unreadable: readonly string[]
  /** Why the last scan failed altogether. */
  failed: string | null
}

export const NO_SCANS: ScanStatus = { running: 0, unreadable: [], failed: null }

export const scanStarted = (s: ScanStatus): ScanStatus => ({ ...s, running: s.running + 1, failed: null })
export const scanEnded = (s: ScanStatus): ScanStatus => ({ ...s, running: Math.max(0, s.running - 1) })

/** A scan of `source` (undefined: of all) answered: it says nothing about the sources it did not scan. */
export function scanRead(s: ScanStatus, source: string | undefined, unreadable: readonly string[]): ScanStatus {
  const others = source === undefined ? [] : s.unreadable.filter((u) => u !== source)
  return { ...s, unreadable: [...new Set([...others, ...unreadable])] }
}

/** Without the warnings about folders that are no longer sources. */
export function forSources(s: ScanStatus, sources: readonly string[]): ScanStatus {
  return { ...s, unreadable: s.unreadable.filter((u) => sources.includes(u)) }
}

export function scanMessage(s: ScanStatus): string | null {
  return [s.failed, s.unreadable.length > 0 ? unreadableSourcesMessage(s.unreadable) : null].filter(Boolean).join(' ') || null
}
