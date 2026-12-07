import type { ConverterSourceScan } from '@shared/types'

const files = (n: number): string => `${n} file${n === 1 ? '' : 's'}`

/** The toast after "Add source…" (counts only, never names or paths); null when there is nothing to say. */
export function sourceScanMessage(scan: ConverterSourceScan): string | null {
  const parts: string[] = []
  if (scan.media.length === 0 && scan.series.length === 0 && scan.dicomErrors.length === 0) parts.push('No videos, pictures or DICOM found.')
  else if (scan.media.length > 0) parts.push(`Added ${files(scan.media.length)}.`)
  if (scan.skipped > 0) parts.push(`Skipped ${files(scan.skipped)} that couldn't be used.`)
  if (scan.truncated) parts.push('The list is incomplete: the folder is too big or too deep.')
  return parts.length > 0 ? parts.join(' ') : null
}
