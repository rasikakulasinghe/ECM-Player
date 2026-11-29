/**
 * "Hide patient names" (Settings › General, user guide §13): names become
 * "Patient #<id>" everywhere in the app, and any folder or file name that
 * contains a patient's name has that name hidden the same way. Ordinary names
 * ("echo", "images") are left alone. Display-only: real paths and names stay
 * untouched in data used to open, convert or export files.
 *
 * Matching (fails closed -- over-hiding beats leaking a name on a projector):
 * the full name in either word order, ignoring case, accents, spacing and
 * punctuation; or any single distinctive word of the name (4+ letters, e.g. a
 * surname on its own) as a whole word. A one-word name only ever matches as a
 * whole word, so "Ann" never hides "Annotations".
 */

export interface NamedPatient {
  id: string
  name: string
}

export function maskedPatientName(id: string): string {
  return `Patient #${id}`
}

/** Lower-case and strip accents so "José" matches "jose". */
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
const wordsOf = (s: string): string[] => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const SEP = '[^\\p{L}\\p{N}]*'
const MIN_WORD = 4

/** Regexes (on folded text) that find this patient's name inside a segment, most specific first. */
function namePatterns(name: string): RegExp[] {
  const words = wordsOf(name)
  if (words.length === 0) return []
  const patterns: RegExp[] = []
  const bounded = (body: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'gu')
  if (words.length >= 2) {
    patterns.push(bounded(words.map(escapeRe).join(SEP)))
    patterns.push(bounded([...words].reverse().map(escapeRe).join(SEP)))
  }
  // Single distinctive words (or the whole one-word name, if it's long enough).
  for (const w of words) if (w.length >= MIN_WORD || (words.length === 1 && w.length >= 3)) patterns.push(bounded(escapeRe(w)))
  return patterns
}

/** True when `segment` contains `name` (see module comment for the rules). */
export function segmentHasName(segment: string, name: string): boolean {
  const folded = fold(segment)
  return namePatterns(name).some((re) => {
    re.lastIndex = 0
    return re.test(folded)
  })
}

/**
 * Replaces each patient-name occurrence in `text` with "Patient #<id>",
 * keeping the rest (separators, dates, suffixes, extensions).
 * Folding (accents/case) preserves length for the common Latin cases, so
 * match offsets map back to the original text; when they don't, the whole
 * segment is masked instead.
 */
export function maskText(text: string, patients: readonly NamedPatient[]): string {
  if (!text || patients.length === 0) return text
  return text
    .split(/([\\/])/)
    .map((part) => (part === '/' || part === '\\' ? part : maskSegment(part, patients)))
    .join('')
}

function maskSegment(segment: string, patients: readonly NamedPatient[]): string {
  const folded = fold(segment)
  const offsetsAlign = folded.length === segment.length
  let out = segment
  let foldedOut = folded
  for (const p of patients) {
    for (const re of namePatterns(p.name)) {
      re.lastIndex = 0
      if (!re.test(foldedOut)) continue
      if (!offsetsAlign) return maskedPatientName(p.id)
      const label = maskedPatientName(p.id)
      let result = ''
      let foldedResult = ''
      let last = 0
      re.lastIndex = 0
      for (const m of foldedOut.matchAll(re)) {
        const start = m.index ?? 0
        result += out.slice(last, start) + label
        foldedResult += foldedOut.slice(last, start) + fold(label)
        last = start + m[0].length
      }
      out = result + out.slice(last)
      foldedOut = foldedResult + foldedOut.slice(last)
    }
  }
  return out
}

/** A copy of the patient tree with every patient's name replaced by "Patient #<id>". */
export function maskPatientNames<T extends NamedPatient>(patients: readonly T[]): T[] {
  return patients.map((p) => ({ ...p, name: maskedPatientName(p.id) }))
}
