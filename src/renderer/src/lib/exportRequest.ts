import type { ExportRequest } from '@shared/types'

export interface ExportChoices {
  selected: ReadonlySet<number>
  excluded: ReadonlySet<number>
  hidePatientNames: boolean
  destination: string
  folderName: string
  safetyConfirmed: boolean
  includeNotes: boolean
  includeBookmarks: boolean
  includeAnnotations: boolean
}

/** What the Export dialog asks main for: its choices, unchanged (NT41). */
export function exportRequest(c: ExportChoices): ExportRequest {
  return {
    playlistIds: [...c.selected],
    excludedItemIds: [...c.excluded],
    hidePatientNames: c.hidePatientNames,
    destinationFolder: c.destination,
    folderName: c.folderName.trim(),
    confirmedSafe: c.safetyConfirmed,
    includeNotes: c.includeNotes,
    includeBookmarks: c.includeBookmarks,
    includeAnnotations: c.includeAnnotations
  }
}
