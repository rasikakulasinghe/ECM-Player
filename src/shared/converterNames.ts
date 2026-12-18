import { safeNameSegment } from './fileNameSlug'
// How a converter source's name appears in file names, and how it is hidden again on screen.

/** A Windows-safe stem: no separators or control characters, no trailing dots/spaces, no reserved device names (A-59). */
export function fileSlug(name: string): string {
  return safeNameSegment(name, { space: '_', fallback: 'file' })
}

/** `needle` as it is written, but only where it stands as a whole word (F41: "LI" never inside "SLICE"). */
const wholeWord = (needle: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu')

/**
 * `text` (a source's label, its output path or an error naming it) with a DICOM source's real label,
 * as typed or as a file name, replaced by its masked one. A patient who isn't in the library is only
 * known from that label. Whole words only; a label with no letters or digits (empty, or only characters
 * a file name can't hold) names nothing and is left alone (F41).
 */
export function hideSourceLabel(text: string, label: string, maskedLabel: string | undefined): string {
  if (!maskedLabel || maskedLabel === label || !/[\p{L}\p{N}]/u.test(label)) return text
  const maskedSlug = fileSlug(maskedLabel)
  return text.replace(wholeWord(fileSlug(label)), () => maskedSlug).replace(wholeWord(label), () => maskedLabel)
}
