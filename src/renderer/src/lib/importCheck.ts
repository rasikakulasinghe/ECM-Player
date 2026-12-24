import type { ImportLeftOutFile, ImportRunResult, ImportVerifyResult } from '@shared/types'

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

const TITLES: Record<ImportLeftOutFile['why'], (n: number) => string> = {
  damaged: (n) => `${count(n, 'file')} left out (damaged)`,
  unreadable: (n) => `${count(n, 'file')} left out (could not be read)`,
  missing: (n) => `${count(n, 'file')} left out (missing from the export)`,
  unsupported: (n) => `${count(n, 'file')} left out (a kind of file the app does not keep)`,
  drawings: (n) => `${count(n, 'picture')} imported without editable drawings (damaged or missing)`
}

/** The done step's lists of files that were not imported, one per reason (N128); empty when all were. */
export function filesLeftOutGroups(files: readonly ImportLeftOutFile[]): { title: string; relativePaths: string[] }[] {
  return (Object.keys(TITLES) as ImportLeftOutFile['why'][])
    .map((why) => ({ why, relativePaths: files.filter((f) => f.why === why).map((f) => f.relativePath) }))
    .filter((g) => g.relativePaths.length > 0)
    .map(({ why, relativePaths }) => ({ title: TITLES[why](relativePaths.length), relativePaths }))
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

/** Import may start only once every question has an answer: none is filled in for the user (NT39). */
export function everyConflictAnswered(
  conflicts: { patientConflicts: readonly { importedId: string }[]; playlistConflicts: readonly { index: number }[] } | null,
  patientChoices: Readonly<Record<string, unknown>>,
  playlistChoices: Readonly<Record<string, unknown>>
): boolean {
  if (!conflicts) return true
  return conflicts.patientConflicts.every((c) => !!patientChoices[c.importedId]) && conflicts.playlistConflicts.every((c) => !!playlistChoices[c.index])
}
