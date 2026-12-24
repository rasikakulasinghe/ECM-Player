// The one Windows-safe file/folder-name rule (F36). Export folders, import folders and converter output
// names all go through it, so a name written by one is found again by the other.

/** Longest name segment we write, well inside Windows' 255-per-segment and 260-per-path limits (F31). */
export const MAX_NAME_LENGTH = 100

const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/**
 * `name` made safe as one Windows path segment: no control characters or `\ / : * ? " < > |`, runs of
 * white space folded to `space`, no trailing dots or spaces (`..` would escape the folder), at most
 * `maxLength` characters (never splitting a surrogate pair), and a reserved device name (CON, LPT1…)
 * prefixed with "_". An empty result becomes `fallback`.
 */
export function safeNameSegment(name: string, options: { space?: string; fallback: string; maxLength?: number }): string {
  const space = options.space ?? ' '
  const trailing = space === '_' ? /[. _]+$/ : /[. ]+$/
  let cleaned = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, '')
    .trim()
    .replace(/\s+/g, space)
    .replace(trailing, '')
  const max = options.maxLength ?? MAX_NAME_LENGTH
  const chars = Array.from(cleaned)
  if (chars.length > max) cleaned = chars.slice(0, max).join('').replace(trailing, '')
  if (!cleaned) return options.fallback
  return RESERVED_WINDOWS_NAME.test(cleaned) ? `_${cleaned}` : cleaned
}
