import { safeNameSegment } from './fileNameSlug'
// How a converter source's name appears in file names, and how it is hidden again on screen.

/** A Windows-safe stem: no separators or control characters, no trailing dots/spaces, no reserved device names (A-59). */
export function fileSlug(name: string): string {
  return safeNameSegment(name, { space: '_', fallback: 'file' })
}

/**
 * `text` (a source's label, its output path or an error naming it) with a DICOM source's real label,
 * as typed or as a file name, replaced by its masked one. A patient who isn't in the library is only
 * known from that label.
 */
export function hideSourceLabel(text: string, label: string, maskedLabel: string | undefined): string {
  if (!maskedLabel || maskedLabel === label) return text
  return text.split(fileSlug(label)).join(fileSlug(maskedLabel)).split(label).join(maskedLabel)
}
