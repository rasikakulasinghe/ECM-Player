/** Headroom for the JSON files, summary and filesystem overhead on top of the media (guide §14). */
const EXPORT_HEADROOM = 1.05

export interface ExportSizeInput {
  /** Main's exact figure (`preflight.neededBytes`): each file on disk once per playlist. Null while pending or unmeasured. */
  measuredBytes: number | null
  /** Sum of the ticked playlists' estimates (whole playlists). */
  totalBytes: number
  /** Files ticked in the ticked playlists, and in them overall (whole playlists). */
  tickedFileCount: number
  totalFiles: number
  /** Whether any item is unticked. */
  anyExcluded: boolean
}

export interface ExportSize {
  /** Bytes the free-space check needs, with headroom. */
  neededBytes: number
  /** Bytes shown in the footer (no headroom). */
  footerBytes: number
  /** The footer shows "up to" -- an unmeasured guess with items unticked. */
  upTo: boolean
}

/**
 * The export's size for the dialog: main's measured figure when it has one (E-37), otherwise
 * the whole ticked playlists' estimates (no per-file sizes are known here, so never less than may be needed).
 */
export function exportSize({ measuredBytes, totalBytes, anyExcluded }: ExportSizeInput): ExportSize {
  if (measuredBytes !== null) return { neededBytes: Math.ceil(measuredBytes * EXPORT_HEADROOM), footerBytes: measuredBytes, upTo: false }
  // F60: unticked files may be smaller than average, so scaling by the share of files left could ask for
  // too little room. Until main has measured, the whole playlists are checked for.
  return { neededBytes: Math.ceil(totalBytes * EXPORT_HEADROOM), footerBytes: totalBytes, upTo: anyExcluded }
}
