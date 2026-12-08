import { extname } from 'node:path'

/**
 * The output file stem (before any `_2`, `_3`… and the extension) for a
 * converter job. With "De-identify copies" on, the source name -- a file name
 * such as `05996_26_BONAKA_…` or a DICOM label `<patient> — <series>` -- is
 * never used: the stem is `converted_<first 8 of the job id>` (A-25).
 */
export function outputStem(label: string, jobId: string, deIdentify: boolean, isDicom: boolean): string {
  if (deIdentify) return `converted_${jobId.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'file'}`
  // Only a file name has an extension to drop, and only at its end: "LV 2.5" is a series description (CR-35).
  return slug(isDicom ? label : label.slice(0, label.length - extname(label).length))
}

/** A Windows-safe stem: no separators or control characters, no trailing dots/spaces, no reserved device names (A-59). */
function slug(name: string): string {
  const cleaned = name
    .trim()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[. _]+$/, '')
  if (!cleaned) return 'file'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(cleaned) ? `_${cleaned}` : cleaned
}
