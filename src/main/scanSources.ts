import type { ScanResult } from '@shared/types'

// Electron-free: the scan of several source folders, one after another (guide §1, M5).

export const NO_SOURCES_MESSAGE = 'No source folders yet. Open Sources in the side menu and click Add folder… first.'

/**
 * Runs `scanOne` on each source in turn and merges the counts. A source whose scan throws (it can't
 * be read) is named in `skipped` and `unreadableSources`, and the next one still scans. Throws only
 * when there is no source at all.
 */
export async function mergeSourceScans(sources: readonly string[], scanOne: (source: string) => Promise<ScanResult>): Promise<ScanResult> {
  if (sources.length === 0) throw new Error(NO_SOURCES_MESSAGE)
  const total: ScanResult = { patients: 0, assessments: 0, recordings: 0, skipped: [], unreadableSources: [] }
  for (const source of sources) {
    let result: ScanResult
    try {
      result = await scanOne(source)
    } catch (err) {
      total.skipped.push((err as Error).message || `Could not read the source folder "${source}".`)
      total.unreadableSources.push(source)
      continue
    }
    // Patient counts are per source: a patient with visits in two sources is counted in each.
    total.patients += result.patients
    total.assessments += result.assessments
    total.recordings += result.recordings
    total.skipped.push(...result.skipped)
    total.unreadableSources.push(...result.unreadableSources)
  }
  return total
}
