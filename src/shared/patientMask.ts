/**
 * "Hide patient names" (Settings › General, user guide §13): names become
 * "Patient #<id>" everywhere in the app, and any folder or file name that
 * contains a patient's name has that name hidden the same way. Ordinary names
 * ("echo", "images") are left alone. Display-only: real paths and names stay
 * untouched in data used to open, convert or export files.
 *
 * Matching (fails closed -- over-hiding beats leaking a name on a projector):
 * the full name in either word order, ignoring case, accents, spacing and
 * punctuation; or, as a whole word, any word of 2+ letters of a name with
 * several words (e.g. "YU" of "YU LI"), or a one-word name of any length
 * ("Li"). Words only ever match whole, so "Ann" never hides "Annotations".
 * The NAME part of a conventional `id_code_NAME_date` or dateless `id_code_NAME` name is always
 * hidden, however short.
 *
 * Lives in `src/shared` so the main process can apply the same rule to what
 * leaves the app: `exportMasker` for exports with names hidden.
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
/** `body` as a whole word (not inside a longer word or number), on folded text. */
const bounded = (body: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'gu')

/** Regexes (on folded text) that find this patient's name inside a segment, most specific first. */
function namePatterns(name: string): RegExp[] {
  const words = wordsOf(name)
  if (words.length === 0) return []
  const patterns: RegExp[] = []
  if (words.length >= 2) {
    patterns.push(bounded(words.map(escapeRe).join(SEP)))
    patterns.push(bounded([...words].reverse().map(escapeRe).join(SEP)))
  }
  // Single words, always whole: every word of 2+ letters ('YU' of 'YU LI'), or a one-word name however short.
  for (const w of words) if (words.length === 1 || w.length >= 2) patterns.push(bounded(escapeRe(w)))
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
 * Conventional library file/folder names, `<id>_<code>_<NAME>_<date>` (the
 * dated pattern `main/nameParse.ts` parses), with anything after the date (a suffix
 * or extension). Not anchored, so a prefixed copy ("Copy of 05001_26_…") is
 * caught too. Groups: 1 id, 2 code, 3 NAME.
 */
const CONVENTIONAL = /(?<![\p{L}\p{N}])(\d+)_(\d+)_(.+?)_(?=\d{8}(?:\d{9})?(?!\d))/gu
/** The same for text that may be masked already: the id inside a "Patient #05001" label starts no name (N57). */
const CONVENTIONAL_IN_APP = new RegExp(`(?<!Patient #)${CONVENTIONAL.source}`, 'gu')

/**
 * Dateless patient folder names, `<id>_<code>_<NAME>`. With no date to end it,
 * NAME runs to the end of the segment (or to a character no file name can have,
 * e.g. the ":" of a message), less a media extension. It never crosses a date
 * group, and an id is at most 7 digits and never follows "#", so dated and
 * already-masked names keep their date and suffix. Groups: 1 id, 2 code, 3 NAME.
 */
const DATELESS =
  /(?<![\p{L}\p{N}#])(\d{1,7})_(\d+)_((?:(?!_\d{8}(?:\d{9})?(?!\d))[^\\/:*?"<>|])+?)(?=(?:\.(?:avi|mp4|m4v|mov|mkv|wmv|webm|mpg|mpeg|jpg|jpeg|png|bmp|gif|tif|tiff|dcm))?(?:$|[\\/:*?"<>|]))/giu

/**
 * One part of a text being masked: words still to be searched, or a finished label. A label is never
 * searched again, so a patient called "Patient 1" can't match inside "Patient #05001" (N57).
 */
type Piece = string | { label: string }

/** Splits every plain piece at the matches of `re`; `toPieces` says what each match becomes. */
function splitPieces(pieces: readonly Piece[], re: RegExp, toPieces: (m: RegExpExecArray) => readonly Piece[] | null): Piece[] {
  const out: Piece[] = []
  // Plain text next to plain text is kept as one piece, so a name across the join is still found.
  const add = (piece: Piece): void => {
    const before = out[out.length - 1]
    if (typeof piece === 'string' && typeof before === 'string') out[out.length - 1] = before + piece
    else if (piece !== '') out.push(piece)
  }
  for (const piece of pieces) {
    if (typeof piece !== 'string') {
      add(piece)
      continue
    }
    let last = 0
    for (const m of piece.matchAll(re)) {
      const replacement = toPieces(m)
      if (!replacement) continue
      add(piece.slice(last, m.index))
      replacement.forEach(add)
      last = m.index + m[0].length
    }
    add(piece.slice(last))
  }
  return out
}

const joinPieces = (pieces: readonly Piece[]): string => pieces.map((p) => (typeof p === 'string' ? p : p.label)).join('')

/** Replaces the patient part of every conventional name in one path segment, dated ones first. */
function maskConventional(
  segment: string,
  datedNames: RegExp,
  dated: (id: string, code: string) => readonly Piece[],
  dateless: (id: string, code: string) => readonly Piece[]
): Piece[] {
  const afterDated = splitPieces([segment], datedNames, (m) => dated(m[1], m[2]))
  return splitPieces(afterDated, DATELESS, (m) => (/\p{L}/u.test(m[3]) ? dateless(m[1], m[2]) : null))
}

/** Finds the in-app labels already in a text: it may be masked twice, by a caller and again by its toast (N57). */
function existingLabels(patients: readonly NamedPatient[]): RegExp {
  // Longest first, so "#1042" is not read as "#1".
  const ids = [...new Set(patients.map((p) => p.id).filter(Boolean))].sort((a, b) => b.length - a.length)
  return new RegExp(`(?<![\\p{L}\\p{N}])Patient #(?:${[...ids.map(escapeRe), '\\d+'].join('|')})(?![\\p{L}\\p{N}])`, 'gu')
}

/** `maskText`'s compiled patterns per patients array (the chooser calls it per candidate per keystroke). */
const compiledForMaskText = new WeakMap<readonly NamedPatient[], { names: CompiledPatient[]; labels: RegExp }>()

/**
 * Replaces each patient-name occurrence in `text` with "Patient #<id>",
 * keeping the rest (separators, dates, suffixes, extensions). The whole NAME
 * part of a conventional `id_code_NAME_date` (or dateless `id_code_NAME`) name
 * is hidden too, so a short name ("YU LI") never shows even when no rule below
 * would catch it.
 * Folding (accents/case) preserves length for the common Latin cases, so
 * match offsets map back to the original text; when they don't, the whole
 * segment is masked instead.
 */
export function maskText(text: string, patients: readonly NamedPatient[]): string {
  if (!text) return text
  let compiled = compiledForMaskText.get(patients)
  if (!compiled) {
    compiled = { names: compile(patients, (p) => maskedPatientName(p.id)), labels: existingLabels(patients) }
    compiledForMaskText.set(patients, compiled)
  }
  const { names, labels } = compiled
  return text
    .split(/([\\/])/)
    .map((part) => {
      if (part === '/' || part === '\\') return part
      const conventional = maskConventional(
        part,
        CONVENTIONAL_IN_APP,
        (id, code) => [`${id}_${code}_`, { label: maskedPatientName(id) }, '_'],
        (id, code) => [`${id}_${code}_`, { label: maskedPatientName(id) }]
      )
      return maskSegment(
        splitPieces(conventional, labels, (m) => [{ label: m[0] }]),
        names
      )
    })
    .join('')
}

/**
 * Shorter ids ("01", "26") are not looked for in free text (F42): they would wipe days of dates and
 * frame numbers. Conventional `id_code_NAME` names still lose their id with the name.
 */
const MIN_FREE_TEXT_ID_LENGTH = 3

const YEAR = '(?:19|20)\\d\\d'
const MONTH = '(?:0?[1-9]|1[0-2])'
const DAY = '(?:0?[1-9]|[12]\\d|3[01])'
const DATE = `(?:${YEAR}([-./])${MONTH}\\1${DAY}|${DAY}([-./])${MONTH}\\2${YEAR}|${MONTH}([-./])${DAY}\\3${YEAR})`
const TIME = '[0-5]?\\d:[0-5]\\d(?::[0-5]\\d)?(?:\\.\\d{1,6})?(?:am|pm|z)?'
/** "v1.2.120", or "1.2.120" without the v; the first number is short, so "05996.1.2" is not one. */
const VERSION = '(?:v\\d{1,2}(?:\\.(?:0|[1-9]\\d{0,3})){1,3}|[1-9]?\\d(?:\\.(?:0|[1-9]\\d{0,3})){2,3})'
const DATE_TIME_OR_VERSION = new RegExp(`^(?:${DATE}(?:t${TIME})?|${TIME}|${VERSION})$`, 'iu')

/**
 * True when the ID found at `start` is only a part of a date, time or version. Judged on the whole
 * token -- the run of numbers joined by `-` `.` `:` or `/` around it -- so an ID that merely touches
 * another number ("05996-2", "05001-20260501") is still hidden (N56).
 */
function insideDateTimeOrVersion(text: string, start: number, length: number): boolean {
  const before = /(?:[\p{L}\p{N}]*\d[-.:/])*$/u.exec(text.slice(0, start))?.[0] ?? ''
  const after = /^(?:[-.:/]\d[\p{L}\p{N}]*)*/u.exec(text.slice(start + length))?.[0] ?? ''
  if (!before && !after) return false
  return DATE_TIME_OR_VERSION.test(before + text.slice(start, start + length) + after)
}

/** The label exports use in place of any patient detail (never an id). */
const EXPORT_PATIENT_LABEL = 'Patient'

/**
 * The masker for exports with "Hide patient names" on: returns `text` with
 * every library patient's name, every library patient ID of 3+ characters (never inside a longer
 * word or number, a date, a time or a version)
 * and the `id_code_NAME` part of conventional `id_code_NAME_date` and dateless
 * `id_code_NAME` names replaced by "Patient". Stricter than the in-app rule:
 * every word of a name with 2+ letters is hidden on its own too ("YU follow-up"
 * for "YU LI").
 * Other text (e.g. "Teaching cases") is kept.
 */
export function exportMasker(patients: readonly NamedPatient[]): (text: string) => string {
  const compiled = compile(patients, () => EXPORT_PATIENT_LABEL)
  const shortWords = [...new Set(patients.flatMap((p) => wordsOf(p.name)).filter((w) => w.length >= 2))]
  if (shortWords.length) compiled.push({ label: EXPORT_PATIENT_LABEL, patterns: shortWords.map((w) => bounded(escapeRe(w))) })
  const ids = [...new Set(patients.map((p) => p.id.trim()).filter((id) => id.length >= MIN_FREE_TEXT_ID_LENGTH))]
    // Longest first, so "05996" wins over a shorter id inside the same token run.
    .sort((a, b) => b.length - a.length)
  const idPattern = ids.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${ids.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
    : null
  return (text: string): string => {
    if (!text) return text
    // Segment by segment: `maskSegment` may have to replace all it is given, which must not be the whole path.
    let out = text
      .split(/([\\/])/)
      .map((part) =>
        part === '/' || part === '\\'
          ? part
          : maskSegment(maskConventional(part, CONVENTIONAL, () => [{ label: EXPORT_PATIENT_LABEL }, '_'], () => [{ label: EXPORT_PATIENT_LABEL }]), compiled)
      )
      .join('')
    // F42: a date, time or version ("2026-05-01", "12:30:05", "v1.2.3") keeps its numbers. Over the whole
    // text, not per path segment: "01/05/2026" is one date.
    if (idPattern) out = out.replace(idPattern, (id: string, at: number, whole: string) => (insideDateTimeOrVersion(whole, at, id.length) ? id : EXPORT_PATIENT_LABEL))
    return out
  }
}

interface CompiledPatient {
  label: string
  patterns: RegExp[]
}

function compile(patients: readonly NamedPatient[], labelFor: (p: NamedPatient) => string): CompiledPatient[] {
  return patients.map((p) => ({ label: labelFor(p), patterns: namePatterns(p.name) })).filter((c) => c.patterns.length > 0)
}

/** Replaces every patient's name in the plain pieces of one path segment. */
function maskSegment(pieces: readonly Piece[], patients: readonly CompiledPatient[]): string {
  let out = [...pieces]
  for (const p of patients) {
    for (const re of p.patterns) {
      const next: Piece[] = []
      for (const piece of out) {
        if (typeof piece !== 'string') {
          next.push(piece)
          continue
        }
        const folded = fold(piece)
        let last = 0
        for (const m of folded.matchAll(re)) {
          // Folding changed the length, so the match can't be placed in the original: hide the whole segment.
          if (folded.length !== piece.length) return p.label
          if (m.index > last) next.push(piece.slice(last, m.index))
          next.push({ label: p.label })
          last = m.index + m[0].length
        }
        if (last < piece.length) next.push(piece.slice(last))
      }
      out = next
    }
  }
  return joinPieces(out)
}

/** Words an anonymiser or a blank form puts where a name goes: hiding them would hide ordinary text. */
const PLACEHOLDER_WORDS = new Set(
  'anonymous anonymised anonymized anonymise anonymize anon unknown unnamed noname name no none nil na patient test case demo'.split(' ')
)

/**
 * Patients read from a DICOM disc or an import package, ready to add to the mask list while their dialog
 * is open. A "name" holding nothing but placeholder words and numbers is dropped; any other is kept whole,
 * as words such as Na or Case are also surnames.
 */
export function incomingPatients(patients: readonly NamedPatient[]): NamedPatient[] {
  return patients.flatMap((p) => {
    const words = wordsOf(p.name)
    const name = words.join(' ')
    const real = words.some((w) => !PLACEHOLDER_WORDS.has(w) && !/^\d+$/.test(w))
    return real && name.length > 1 ? [{ id: p.id, name }] : []
  })
}

/** Hides each incoming name behind its own neutral label, which never carries an ID from the files. */
export function incomingMasker(names: readonly { name: string; label: string }[]): (text: string) => string {
  const compiled = compile(
    incomingPatients(names.map((n) => ({ id: n.label, name: n.name }))),
    (p) => p.id
  )
  return (text) =>
    text
      .split(/([\\/])/)
      .map((part) => (part === '/' || part === '\\' ? part : maskSegment([part], compiled)))
      .join('')
}

/** A copy of the patient tree with every patient's name replaced by "Patient #<id>". */
export function maskPatientNames<T extends NamedPatient>(patients: readonly T[]): T[] {
  return patients.map((p) => ({ ...p, name: maskedPatientName(p.id) }))
}
