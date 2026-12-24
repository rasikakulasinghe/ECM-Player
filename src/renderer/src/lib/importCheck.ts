import type { ImportRunResult, ImportVerifyResult } from '@shared/types'

// Guide §15: what the Import window says after checking a package and after importing it.

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** The heading of the check step. "All files verified" only when every file was checked against a checksum (N2). */
export function verifyHeading(r: Pick<ImportVerifyResult, 'ok' | 'badFileCount' | 'unverifiedCount' | 'files'>): string {
  if (r.ok) return 'All files verified.'
  if (r.files.length === 0) return 'This package holds no recordings.'
  const parts: string[] = []
  if (r.badFileCount > 0) parts.push(`${count(r.badFileCount, 'file')} damaged or missing`)
  if (r.unverifiedCount > 0) parts.push(`${count(r.unverifiedCount, 'file')} could not be verified`)
  return `${parts.join(' · ')}.`
}

/** The done step's line about notes and bookmarks that were left out, or null when there are none. */
export function leftOutMessage(r: Pick<ImportRunResult, 'notesLeftOut' | 'bookmarksLeftOut'>): string | null {
  const parts: string[] = []
  if (r.notesLeftOut > 0) parts.push(count(r.notesLeftOut, 'note'))
  if (r.bookmarksLeftOut > 0) parts.push(count(r.bookmarksLeftOut, 'bookmark'))
  if (parts.length === 0) return null
  const one = r.notesLeftOut + r.bookmarksLeftOut === 1
  return `${parts.join(' and ')} ${one ? 'was' : 'were'} left out: the export does not say which recording ${one ? 'it belongs' : 'they belong'} to, or that recording was not imported.`
}
